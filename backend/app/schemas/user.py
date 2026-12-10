from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth import LoginRequest, UserResponse
from app.schemas.common import Division


class UserCreate(LoginRequest):
    action_assignees: list[str] = Field(default_factory=list, alias="actionAssignees", max_length=250)
    can_create_follow_ups: bool = Field(default=False, alias="canCreateFollowUps")
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["Admin", "Staff"] = "Staff"
    lead_division: Division | None = Field(default=None, alias="leadDivision")
    can_create_leads: bool = Field(default=False, alias="canCreateLeads")
    lead_access: dict[Division, bool] = Field(default_factory=dict, alias="leadAccess")
    lead_actions: dict[Division, list[Literal["edit", "delete"]]] = Field(default_factory=dict, alias="leadActions")
    can_edit_follow_ups: bool = Field(default=False, alias="canEditFollowUps")
    can_delete_follow_ups: bool = Field(default=False, alias="canDeleteFollowUps")

    @field_validator("name")
    @classmethod
    def nonempty_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Enter a name")
        return value


class UserUpdate(BaseModel):
    action_assignees: list[str] = Field(default_factory=list, alias="actionAssignees", max_length=250)
    can_create_follow_ups: bool | None = Field(default=None, alias="canCreateFollowUps")
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    expected_version: int = Field(alias="expectedVersion", ge=1)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    email: str | None = Field(default=None, min_length=3, max_length=254)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    role: Literal["Admin", "Staff"] | None = None
    is_active: bool | None = Field(default=None, alias="isActive")
    lead_division: Division | None = Field(default=None, alias="leadDivision")
    can_create_leads: bool | None = Field(default=None, alias="canCreateLeads")
    lead_access: dict[Division, bool] = Field(default_factory=dict, alias="leadAccess")
    lead_actions: dict[Division, list[Literal["edit", "delete"]]] = Field(default_factory=dict, alias="leadActions")
    can_edit_follow_ups: bool | None = Field(default=None, alias="canEditFollowUps")
    can_delete_follow_ups: bool | None = Field(default=None, alias="canDeleteFollowUps")

    @model_validator(mode="before")
    @classmethod
    def require_changes(cls, value):
        if isinstance(value, dict):
            if any(item is None and key not in {"leadDivision", "lead_division"} for key, item in value.items()):
                raise ValueError("Omit unchanged fields rather than sending null")
            if not set(value) - {"expectedVersion", "expected_version"}:
                raise ValueError("Provide at least one field to update")
        return value

    @field_validator("name")
    @classmethod
    def trimmed_name(cls, value):
        return UserCreate.nonempty_name(value)

    @field_validator("email")
    @classmethod
    def normalized_email(cls, value):
        return LoginRequest.normalized_email(value)


class ManagedUser(UserResponse):
    created_at: datetime = Field(alias="createdAt")


class UserDirectory(BaseModel):
    users: list[ManagedUser]
    canManageUsers: bool
    canManageRolePermissions: bool = False
    adminCount: int | None
    adminLimit: int = 2
    scope: Literal["All accounts", "Staff only", "My profile"]
