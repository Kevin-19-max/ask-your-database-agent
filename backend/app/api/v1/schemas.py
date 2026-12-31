from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Role = Literal["owner", "regular_user", "applicant"]


class PersonaOut(BaseModel):
    sign_in_identifier: str
    role: Role


class UserOut(BaseModel):
    id: int
    sign_in_identifier: str


class WorkspaceRef(BaseModel):
    id: int
    name: str


class AccessRequestOut(BaseModel):
    id: int
    requester: str
    status: Literal["pending", "approved", "rejected"]
    requested_at: datetime
    decided_at: datetime | None


class MeOut(BaseModel):
    user: UserOut
    role: Role
    workspace: WorkspaceRef | None
    access_request: AccessRequestOut | None
    identity_mode: str


class ConnectionOut(BaseModel):
    status: Literal["connected", "unavailable", "not_configured"]
    provider: str | None = None
    database: str | None = None


class WorkspaceOut(BaseModel):
    id: int
    name: str
    my_role: Role
    connection: ConnectionOut
    examples: list[str]


class MemberOut(BaseModel):
    user_id: int
    sign_in_identifier: str
    role: Literal["owner", "regular_user"]
    state: Literal["active", "removed"]
    joined_at: datetime
    removed_at: datetime | None


class QuestionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=1, max_length=2000)

    @field_validator("question")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Question must not be blank")
        return value.strip()


class QueryResultOut(BaseModel):
    columns: list[str]
    rows: list[list[dict[str, Any]]]
    row_count: int
    truncated: bool
    truncation_reason: str | None


class QuerySummaryOut(BaseModel):
    id: int
    question: str
    operation: str | None
    status: str
    error_code: str | None
    requester: str
    submitted_at: datetime
    duration_ms: int | None


class QueryDetailOut(QuerySummaryOut):
    validation_status: Literal["passed", "rejected", "not_run"]
    stopped_at: Literal["asked", "schema", "sql", "checked", "ran"] | None
    sql: str | None
    execution_started_at: datetime | None
    execution_finished_at: datetime | None
    result: QueryResultOut | None


class QueryPageOut(BaseModel):
    items: list[QuerySummaryOut]
    next_before: int | None
