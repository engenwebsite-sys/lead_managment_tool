from datetime import date, datetime
from typing import Literal
from pydantic import Field, model_validator
from app.schemas.common import ApiModel, Division

ProjectStatus = Literal["Not started", "Active", "On hold", "Completed", "Cancelled"]


class ProjectFields(ApiModel):
    name: str = Field(min_length=1, max_length=200)
    company: str = Field(default="", max_length=120)
    division: Division | None = None
    start_date: date = Field(alias="startDate")
    expected_end_date: date | None = Field(default=None, alias="expectedEndDate")
    actual_completion_date: date | None = Field(default=None, alias="actualCompletionDate")
    status: ProjectStatus = "Active"
    in_charge_key: str = Field(default="", alias="inChargeKey", max_length=50)
    description: str = Field(default="", max_length=10000)
    staff_ids: list[str] = Field(default_factory=list, alias="staffIds", max_length=250)

    @model_validator(mode="after")
    def valid_dates(self):
        from zoneinfo import ZoneInfo
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        if self.expected_end_date and self.expected_end_date < self.start_date:
            raise ValueError("Expected end date cannot be before the start date")
        if self.status == "Completed" and self.actual_completion_date is None:
            raise ValueError("Completed projects require an actual completion date")
        if self.actual_completion_date and (self.actual_completion_date < self.start_date or self.actual_completion_date > today):
            raise ValueError("Completion date must be between the start date and today")
        if self.status != "Completed" and self.actual_completion_date:
            raise ValueError("Only completed projects can have an actual completion date")
        return self


class ProjectCreate(ProjectFields):
    linked_lead_id: str | None = Field(default=None, alias="linkedLeadId", min_length=1, max_length=36)


class ProjectEdit(ProjectFields):
    expected_version: int = Field(alias="expectedVersion", ge=1)


class ProjectResponse(ApiModel):
    id: str
    reference: str
    name: str
    company: str
    division: Division
    linked_lead_id: str | None = Field(alias="linkedLeadId")
    start_date: date = Field(alias="startDate")
    expected_end_date: date | None = Field(alias="expectedEndDate")
    actual_completion_date: date | None = Field(alias="actualCompletionDate")
    status: ProjectStatus
    in_charge_key: str = Field(alias="inChargeKey")
    in_charge_name: str = Field(alias="inChargeName")
    description: str
    created_at: datetime = Field(alias="createdAt")
    updated_at: datetime = Field(alias="updatedAt")
    archived_at: datetime | None = Field(alias="archivedAt")
    version: int
    staff_ids: list[str] = Field(default_factory=list, alias="staffIds")
    overdue: bool


class VersionRequest(ApiModel):
    expected_version: int = Field(alias="expectedVersion", ge=1)


class ProgressCreate(ApiModel):
    body: str = Field(min_length=1, max_length=10000)


class ProgressEdit(ProgressCreate, VersionRequest):
    pass


class ProgressResponse(ProgressCreate):
    id: str
    project_id: str = Field(alias="projectId")
    author: str
    created_at: datetime = Field(alias="createdAt")
    updated_at: datetime = Field(alias="updatedAt")
    version: int


class ChangeResponse(ApiModel):
    id: str
    message: str
    actor: str
    changes: dict
    created_at: datetime = Field(alias="createdAt")
