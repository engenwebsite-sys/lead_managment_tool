from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from app.db.database import get_db
from app.db.operations import database_operation
from app.core.security import get_current_user
from app.models.team_member import TeamMember
from app.models.user import User, UserAuditEvent
from app.routers.users import require_owner
from app.schemas.pagination import Page
from app.schemas.team_member import TeamMemberCreate, TeamMemberResponse, TeamMemberUpdate
from app.services.assignees import directory

router = APIRouter(prefix="/api/team-members", tags=["Team members"])


def admin_only(user):
    if user.role != "Admin":
        raise HTTPException(403, "Only administrators can view the team directory")


def validate_link(db, payload):
    if payload["linked_user_id"]:
        user = db.scalar(select(User).where(User.id == payload["linked_user_id"]).with_for_update())
        if user is None or not user.is_active:
            raise HTTPException(422, "Select an active login account")
        if user.role == "Staff" and set(payload["divisions"]) - user.lead_access.keys():
            raise HTTPException(422, "The linked account needs access to every selected division")


def snapshot(item):
    return TeamMemberResponse.model_validate(item).model_dump(mode="json", by_alias=True)


@router.get("/assignees")
def choices(response: Response, user=Depends(get_current_user), db=Depends(get_db)):
    admin_only(user)
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        return directory(db, include_inactive=True)


@router.get("", response_model=Page[TeamMemberResponse])
def list_members(response: Response, page: Annotated[int, Query(ge=1, le=100000)] = 1,
                 pageSize: Annotated[int, Query(ge=1, le=100)] = 25, q: Annotated[str, Query(max_length=120)] = "",
                 user=Depends(get_current_user), db=Depends(get_db)):
    admin_only(user)
    response.headers["Cache-Control"] = "no-store"
    with database_operation(db):
        from app.services.pagination import search
        query = search(select(TeamMember), q.strip(), [TeamMember.name, TeamMember.email, TeamMember.phone])
        total = db.scalar(select(func.count()).select_from(query.subquery()))
        items = db.scalars(query.order_by(TeamMember.name, TeamMember.id).offset((page - 1) * pageSize).limit(pageSize)).all()
        pages = max(1, (total + pageSize - 1) // pageSize)
        return {"items": items, "total": total, "page": page, "pageSize": pageSize, "pages": pages, "hasMore": page < pages}


@router.post("", response_model=TeamMemberResponse, status_code=201)
def create_member(data: TeamMemberCreate, owner=Depends(require_owner), db=Depends(get_db)):
    with database_operation(db):
        payload = data.model_dump(by_alias=False)
        validate_link(db, payload)
        item = TeamMember(**payload)
        db.add(item)
        db.flush()
        db.add(UserAuditEvent(actor_id=owner.id, target_id=owner.id, action="Team member created", changes={"memberId": item.id, "after": snapshot(item)}))
        db.commit()
        return item


@router.put("/{member_id}", response_model=TeamMemberResponse)
def update_member(member_id: str, data: TeamMemberUpdate, owner=Depends(require_owner), db=Depends(get_db)):
    with database_operation(db):
        item = db.scalar(select(TeamMember).where(TeamMember.id == member_id).with_for_update().execution_options(populate_existing=True))
        if item is None:
            raise HTTPException(404, "Team member not found")
        if item.version != data.expected_version:
            raise HTTPException(409, "Team member changed. Reload before saving")
        payload = data.model_dump(exclude={"expected_version"}, by_alias=False)
        validate_link(db, payload)
        before = snapshot(item)
        for key, value in payload.items():
            setattr(item, key, value)
        item.version += 1
        db.add(UserAuditEvent(actor_id=owner.id, target_id=owner.id, action="Team member updated", changes={"memberId": item.id, "before": before, "after": snapshot(item)}))
        db.commit()
        return item
