from datetime import datetime, timezone
from typing import Annotated
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import Field
from sqlalchemy import delete, func, select
from app.db.operations import database_operation
from app.models.lead import Lead
from app.models.project import Project, ProjectViewer, ProjectUpdate, ProjectChange
from app.models.user import User
from app.schemas.common import ApiModel, Division
from app.schemas.pagination import Page
from app.schemas.project import (ProjectCreate, ProjectEdit, ProjectResponse, ProjectStatus,
    VersionRequest, ProgressCreate, ProgressEdit, ProgressResponse, ChangeResponse)
from app.services.assignees import directory
from app.services.concurrency import claim_version
from app.services.crm_access import actor, get_crm_db
from app.services.pagination import search

router = APIRouter(prefix="/api/projects", tags=["Active Projects"])


class ProjectList(ApiModel):
    page: int = Field(default=1, ge=1, le=100000)
    page_size: int = Field(default=25, alias="pageSize", ge=1, le=100)
    paged: bool = True
    q: str = Field(default="", max_length=120)
    division: Division | None = None
    status: ProjectStatus | None = None
    in_charge_key: str | None = Field(default=None, alias="inChargeKey", max_length=50)
    archived: bool = False


def admin(db):
    user = actor(db)
    if user.role != "Admin":
        raise HTTPException(403, "Only administrators can manage projects")
    return user


def scope(db, query):
    user = actor(db)
    if user.role == "Staff":
        query = query.where(Project.archived_at.is_(None), Project.division.in_(tuple(user.lead_access)),
            Project.id.in_(select(ProjectViewer.project_id).where(ProjectViewer.user_id == user.id)))
    return query


def find(db, project_id, lock=False):
    query = scope(db, select(Project)).where(Project.id == project_id)
    if lock:
        query = query.with_for_update()
    item = db.scalar(query.execution_options(populate_existing=True))
    if item is None:
        raise HTTPException(404, "Project not found")
    return item


def writable(item):
    if item.archived_at is not None:
        raise HTTPException(409, "Restore this project before editing it")


def viewer_ids(db, item):
    return sorted(db.scalars(select(ProjectViewer.user_id).where(ProjectViewer.project_id == item.id)).all())


def payload(db, item, viewers=None):
    value = {column.name: getattr(item, column.name) for column in Project.__table__.columns if column.name != "created_by"}
    for key in ("created_at", "updated_at", "archived_at"):
        if value[key] is not None and value[key].tzinfo is None:
            value[key] = value[key].replace(tzinfo=timezone.utc)
    value["staff_ids"] = (viewer_ids(db, item) if viewers is None else viewers) if actor(db).role == "Admin" else []
    value["overdue"] = bool(item.expected_end_date and item.expected_end_date < datetime.now(ZoneInfo("Asia/Kolkata")).date()
        and item.status in {"Active", "On hold", "Not started"} and item.archived_at is None)
    return ProjectResponse.model_validate(value)


def state(db, item):
    value = payload(db, item).model_dump(mode="json", by_alias=True)
    return {key: val for key, val in value.items() if key not in {"overdue", "updatedAt", "version"}}


def record_change(db, item, message, before=None, after=None):
    changes = {key: {"before": (before or {}).get(key), "after": val} for key, val in (after or {}).items()
        if (before or {}).get(key) != val}
    db.add(ProjectChange(project_id=item.id, message=message, actor=actor(db).name, changes=changes))


def validate_access(db, fields, item=None):
    if not fields["company"] or not fields["division"]:
        raise HTTPException(422, "Company and division are required")
    ids = sorted(set(fields.pop("staff_ids")))
    users = db.scalars(select(User).where(User.id.in_(ids)).with_for_update()).all() if ids else []
    if len(users) != len(ids) or any(user.role != "Staff" or not user.is_active or fields["division"] not in user.lead_access for user in users):
        raise HTTPException(422, "Select active Staff with access to the project division")
    key = fields["in_charge_key"]
    retain = item is not None and key == item.in_charge_key and fields["division"] == item.division
    if key and not retain:
        option = next((choice for choice in directory(db, fields["division"]) if choice["id"] == key), None)
        if option is None:
            raise HTTPException(422, "Select an active in-charge from this division")
        fields["in_charge_name"] = option["name"]
    else:
        fields["in_charge_name"] = item.in_charge_name if key and retain else ""
    return ids


def save_viewers(db, item, ids):
    existing = set(viewer_ids(db, item))
    removed = existing - set(ids)
    if removed:
        db.execute(delete(ProjectViewer).where(ProjectViewer.project_id == item.id, ProjectViewer.user_id.in_(removed)))
    db.add_all([ProjectViewer(project_id=item.id, user_id=user_id) for user_id in set(ids) - existing])
    db.flush()


def page_result(db, query, page, size, render):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = db.scalars(query.offset((page - 1) * size).limit(size)).all()
    pages = max(1, (total + size - 1) // size)
    return {"items": render(rows), "total": total, "page": page, "pageSize": size, "pages": pages, "hasMore": page < pages}


@router.get("/availability")
def availability(response: Response, db=Depends(get_crm_db)):
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        return {"canView": actor(db).role == "Admin" or db.scalar(scope(db, select(Project.id)).limit(1)) is not None}


@router.get("/options")
def options(response: Response, db=Depends(get_crm_db)):
    admin(db)
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        users = db.scalars(select(User).where(User.role == "Staff").order_by(User.name, User.id)).all()
        return {"inCharges": directory(db), "staff": [{"id": user.id, "name": user.name,
            "divisions": list(user.lead_access), "isActive": user.is_active} for user in users]}


@router.get("/filters")
def project_filters(response: Response, db=Depends(get_crm_db)):
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        rows = db.execute(scope(db, select(Project.in_charge_key, Project.in_charge_name)).where(Project.in_charge_key != "").distinct()).all()
        choices = {key: name for key, name in rows}
        return [{"id": key, "name": name} for key, name in sorted(choices.items(), key=lambda item: (item[1].casefold(), item[0]))]


@router.get("", response_model=Page[ProjectResponse])
def list_projects(response: Response, filters: Annotated[ProjectList, Query()], db=Depends(get_crm_db)):
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        query = scope(db, select(Project)).where(Project.archived_at.is_not(None) if filters.archived else Project.archived_at.is_(None))
        if filters.division:
            query = query.where(Project.division == filters.division)
        if filters.status:
            query = query.where(Project.status == filters.status)
        if filters.in_charge_key:
            query = query.where(Project.in_charge_key == filters.in_charge_key)
        query = search(query, filters.q, [Project.name, Project.company, Project.reference]).order_by(Project.updated_at.desc(), Project.id)
        def render(rows):
            viewers = {}
            if rows and actor(db).role == "Admin":
                for pid, uid in db.execute(select(ProjectViewer.project_id, ProjectViewer.user_id).where(ProjectViewer.project_id.in_([row.id for row in rows]))):
                    viewers.setdefault(pid, []).append(uid)
            return [payload(db, row, sorted(viewers.get(row.id, []))) for row in rows]
        return page_result(db, query, filters.page, filters.page_size, render)


@router.post("", response_model=ProjectResponse, status_code=201)
def create_project(data: ProjectCreate, db=Depends(get_crm_db)):
    user = admin(db)
    with database_operation(db):
        fields = data.model_dump(by_alias=False)
        if data.linked_lead_id:
            lead = db.scalar(select(Lead).where(Lead.id == data.linked_lead_id, Lead.deleted_at.is_(None)).with_for_update())
            if lead is None:
                raise HTTPException(422, "Select an available lead")
            fields.update(company=lead.customer, division=lead.division)
        ids = validate_access(db, fields)
        item = Project(**fields, created_by=user.id)
        db.add(item)
        db.flush()
        save_viewers(db, item, ids)
        record_change(db, item, "Project created", after=state(db, item))
        db.commit()
        return payload(db, item)


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(project_id: str, response: Response, db=Depends(get_crm_db)):
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        return payload(db, find(db, project_id))


@router.put("/{project_id}", response_model=ProjectResponse)
def edit_project(project_id: str, data: ProjectEdit, db=Depends(get_crm_db)):
    admin(db)
    with database_operation(db):
        item = find(db, project_id, lock=True)
        writable(item)
        before = state(db, item)
        fields = data.model_dump(exclude={"expected_version"}, by_alias=False)
        ids = validate_access(db, fields, item)
        claim_version(db, Project, item, data.expected_version)
        for key, value in fields.items():
            setattr(item, key, value)
        item.updated_at = datetime.now(timezone.utc)
        save_viewers(db, item, ids)
        record_change(db, item, "Project details updated", before, state(db, item))
        db.commit()
        return payload(db, item)


@router.post("/{project_id}/archive", response_model=ProjectResponse)
@router.post("/{project_id}/restore", response_model=ProjectResponse)
def archive_project(project_id: str, data: VersionRequest, request: Request, db=Depends(get_crm_db)):
    admin(db)
    with database_operation(db):
        item = find(db, project_id, lock=True)
        restore = request.url.path.endswith("/restore")
        if (item.archived_at is None) == restore:
            raise HTTPException(409, "Project is already restored" if restore else "Project is already archived")
        before = state(db, item)
        claim_version(db, Project, item, data.expected_version)
        item.archived_at = None if restore else datetime.now(timezone.utc)
        item.updated_at = datetime.now(timezone.utc)
        record_change(db, item, "Project restored" if restore else "Project archived", before, state(db, item))
        db.commit()
        return payload(db, item)


@router.get("/{project_id}/updates", response_model=Page[ProgressResponse])
@router.get("/{project_id}/history", response_model=Page[ChangeResponse])
def project_activity(project_id: str, request: Request, response: Response,
                     page: Annotated[int, Query(ge=1, le=100000)] = 1,
                     pageSize: Annotated[int, Query(ge=1, le=100)] = 25, paged: bool = True, db=Depends(get_crm_db)):
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        find(db, project_id)
        history = request.url.path.endswith("/history")
        model = ProjectChange if history else ProjectUpdate
        query = select(model).where(model.project_id == project_id).order_by(model.created_at.desc(), model.id)
        def render(rows):
            result = []
            for row in rows:
                schema = ChangeResponse if history else ProgressResponse
                item = schema.model_validate(row).model_dump(by_alias=True, mode="json")
                if history and actor(db).role == "Staff":
                    item["changes"].pop("staffIds", None)
                result.append(item)
            return result
        return page_result(db, query, page, pageSize, render)


@router.post("/{project_id}/updates", response_model=ProgressResponse, status_code=201)
def add_progress(project_id: str, data: ProgressCreate, db=Depends(get_crm_db)):
    user = admin(db)
    with database_operation(db):
        item = find(db, project_id, lock=True)
        writable(item)
        note = ProjectUpdate(project_id=item.id, body=data.body, author=user.name)
        db.add(note)
        db.flush()
        item.updated_at = datetime.now(timezone.utc)
        record_change(db, item, "Progress update added", after={"updateId": note.id, "body": note.body})
        db.commit()
        return note


@router.put("/{project_id}/updates/{update_id}", response_model=ProgressResponse)
def edit_progress(project_id: str, update_id: str, data: ProgressEdit, db=Depends(get_crm_db)):
    admin(db)
    with database_operation(db):
        item = find(db, project_id, lock=True)
        writable(item)
        note = db.scalar(select(ProjectUpdate).where(ProjectUpdate.id == update_id, ProjectUpdate.project_id == item.id).with_for_update().execution_options(populate_existing=True))
        if note is None:
            raise HTTPException(404, "Progress update not found")
        before = {"body": note.body}
        claim_version(db, ProjectUpdate, note, data.expected_version)
        note.body = data.body
        note.updated_at = item.updated_at = datetime.now(timezone.utc)
        record_change(db, item, "Progress update corrected", before, {"updateId": note.id, "body": note.body})
        db.commit()
        return note
