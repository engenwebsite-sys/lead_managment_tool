"""Stable directory keys distinguish real login accounts from name-only members."""
from fastapi import HTTPException
from sqlalchemy import select
from app.models.team_member import TeamMember
from app.models.user import User
from app.schemas.common import DIVISION_VALUES


def directory(db, division=None, include_inactive=False):
    users = db.scalars(select(User).order_by(User.name, User.id)).all()
    members = db.scalars(select(TeamMember).order_by(TeamMember.name, TeamMember.id)).all()
    accounts = {user.id: user for user in users}
    result = []
    for user in users:
        divisions = list(DIVISION_VALUES) if user.role == "Admin" else list(user.lead_access)
        if (include_inactive or user.is_active) and (division is None or division in divisions):
            result.append({"id": user.id, "name": user.name, "kind": "Login account", "divisions": divisions, "isActive": user.is_active})
    for member in members:
        linked = accounts.get(member.linked_user_id)
        active = member.is_active and (linked is None or linked.is_active)
        divisions = [name for name in member.divisions if linked is None or linked.role == "Admin" or name in linked.lead_access]
        if (include_inactive or active) and (division is None or division in divisions):
            result.append({"id": "member:" + member.id, "name": member.name, "kind": "Team member", "divisions": divisions, "isActive": active})
    return sorted(result, key=lambda item: (item["name"].casefold(), item["kind"], item["id"]))


def permitted_options(db, user, division):
    choices = directory(db, division)
    if user is None or user.role == "Admin":
        return choices
    allowed = set(user.action_assignees or []) | {user.id}
    return [item for item in choices if item["id"] in allowed]


def resolve_delegation(db, changes, role, target=None):
    if role == "Admin":
        if changes.get("action_assignees"):
            raise HTTPException(422, "Assignee permissions apply only to Staff accounts")
        changes["action_assignees"] = []
    elif "action_assignees" in changes:
        values = sorted(set(changes["action_assignees"]))
        valid = {item["id"] for item in directory(db)}
        retained = set(target.action_assignees or []) if target else set()
        if any(value not in valid and value not in retained for value in values):
            raise HTTPException(422, "Choose active assignees from the team directory")
        changes["action_assignees"] = values
