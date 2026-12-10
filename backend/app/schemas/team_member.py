from datetime import datetime
from pydantic import Field, field_validator
from app.schemas.common import ApiModel, Contact, Division


class TeamMemberCreate(ApiModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(default="", max_length=254)
    phone: str = Field(default="", max_length=40)
    divisions: list[Division] = Field(min_length=1, max_length=6)
    linked_user_id: str | None = Field(default=None, alias="linkedUserId", min_length=1, max_length=36)
    is_active: bool = Field(default=True, alias="isActive")
    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        return Contact.valid_email(value)

    @field_validator("divisions")
    @classmethod
    def unique_divisions(cls, value):
        return sorted(set(value))


class TeamMemberUpdate(TeamMemberCreate):
    expected_version: int = Field(alias="expectedVersion", ge=1)


class TeamMemberResponse(TeamMemberCreate):
    id: str
    version: int
    created_at: datetime = Field(alias="createdAt")
