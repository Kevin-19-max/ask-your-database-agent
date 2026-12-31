"""V1 HTTP API: one workspace, predefined users, SELECT-only questions with history.

Every route resolves the caller through the configured IdentityProvider and derives roles
from active membership rows on each request. Client-supplied roles are never accepted.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.errors import HistoryStorageNotConfigured, NotAuthenticated
from app.api.v1.runtime import V1Runtime
from app.api.v1.schemas import (
    AccessRequestOut,
    ConnectionOut,
    MemberOut,
    MeOut,
    PersonaOut,
    QueryDetailOut,
    QueryPageOut,
    QueryResultOut,
    QuerySummaryOut,
    QuestionIn,
    UserOut,
    WorkspaceOut,
    WorkspaceRef,
)
from app.database.dependencies import get_application_session
from app.database.session import ApplicationDatabase
from app.identity import Principal
from app.models import AccessRequest
from app.repositories.workspaces import list_members, list_users, single_workspace
from app.services.history import HistoryDetail, HistoryEntry, QueryHistoryService
from app.services.read_only_query import ReadOnlyQueryService
from app.services.workspace_v1 import ResourceNotFound, WorkspaceV1Service

router = APIRouter(prefix="/api/v1")
SessionDep = Annotated[Session, Depends(get_application_session, scope="function")]


def runtime(request: Request) -> V1Runtime:
    return request.app.state.v1


def current_principal(request: Request) -> Principal:
    # Resolved in its own short transaction so it never holds the SQLite write lock while a
    # route opens further sessions.
    database: ApplicationDatabase = request.app.state.application_database
    with database.session() as session:
        principal = runtime(request).identity.resolve(request, session)
    if principal is None:
        raise NotAuthenticated()
    return principal


PrincipalDep = Annotated[Principal, Depends(current_principal)]
RuntimeDep = Annotated[V1Runtime, Depends(runtime)]


def request_out(request: AccessRequest, requester: str) -> AccessRequestOut:
    return AccessRequestOut(
        id=request.access_request_id,
        requester=requester,
        status=request.status,
        requested_at=request.requested_at,
        decided_at=request.decided_at,
    )


def summary_out(entry: HistoryEntry) -> QuerySummaryOut:
    row = entry.row
    return QuerySummaryOut(
        id=row.query_record_id,
        question=entry.question,
        status=row.status,
        operation=row.operation,
        error_code=row.error_code,
        requester=row.requester,
        submitted_at=row.submitted_at,
        duration_ms=row.duration_ms,
    )


def detail_out(detail: HistoryDetail) -> QueryDetailOut:
    row = detail.entry.row
    result = None
    if detail.result is not None and detail.stored is not None:
        result = QueryResultOut(
            columns=detail.result["columns"],
            rows=detail.result["rows"],
            row_count=detail.stored.row_count,
            truncated=detail.stored.truncated,
            truncation_reason=detail.stored.truncation_reason,
        )
    # The submission endpoint and history both report only milestones backed by stored data.
    validation = "not_run"
    stopped_at = None
    if row.execution_started_at is not None:
        validation = "passed"
        if row.status != "succeeded":
            stopped_at = "ran"
    elif row.status == "denied":
        validation = "passed"
        stopped_at = "checked"
    elif row.status == "blocked" and detail.entry.sql is not None:
        validation = "rejected"
        stopped_at = "checked"
    elif row.error_code in ("invalid_question", "question_requires_text"):
        stopped_at = "asked"
    elif row.error_code == "target_unavailable":
        stopped_at = "schema"
    elif row.status in ("not_generated", "failed"):
        stopped_at = "sql"
    return QueryDetailOut(
        validation_status=validation,
        stopped_at=stopped_at,
        **summary_out(detail.entry).model_dump(),
        sql=detail.entry.sql,
        execution_started_at=row.execution_started_at,
        execution_finished_at=row.execution_finished_at,
        result=result,
    )


@router.get("/dev/personas", response_model=list[PersonaOut])
def personas(session: SessionDep, v1: RuntimeDep) -> list[PersonaOut]:
    """Development persona list. Absent (404) unless development personas are enabled."""
    if v1.identity.name != "development_persona":
        raise ResourceNotFound()
    workspace = single_workspace(session)
    roles = {
        member.user_id: member.role
        for member in list_members(session, workspace.workspace_id)
        if member.state == "active"
    }
    return [
        PersonaOut(sign_in_identifier=identifier, role=roles.get(user_id, "applicant"))
        for user_id, identifier in list_users(session)
    ]


@router.get("/me", response_model=MeOut)
def me(principal: PrincipalDep, session: SessionDep, v1: RuntimeDep) -> MeOut:
    service = WorkspaceV1Service(session)
    context = service.context(principal)
    latest = service.my_request(principal)
    return MeOut(
        user=UserOut(id=principal.user_id, sign_in_identifier=principal.sign_in_identifier),
        role=context.role,
        workspace=None
        if context.role == "applicant"
        else WorkspaceRef(id=context.workspace_id, name=context.name),
        access_request=None
        if latest is None
        else request_out(latest, principal.sign_in_identifier),
        identity_mode=v1.identity.name,
    )


@router.get("/workspace", response_model=WorkspaceOut)
def workspace(principal: PrincipalDep, session: SessionDep, v1: RuntimeDep) -> WorkspaceOut:
    service = WorkspaceV1Service(session)
    access = service.require_member(principal)
    context = service.context(principal)
    connection = ConnectionOut(status=v1.connection_status())
    if access.role == "owner":
        connection.provider = v1.targets.provider
        connection.database = v1.targets.sqlite_database
    return WorkspaceOut(
        id=context.workspace_id,
        name=context.name,
        my_role=access.role,
        connection=connection,
        examples=[
            "Which products are in stock?",
            "Which products are out of stock?",
            "Where are our customers located?",
            "How many orders are there by status?",
        ],
    )


@router.get("/workspace/members", response_model=list[MemberOut])
def members(principal: PrincipalDep, session: SessionDep) -> list[MemberOut]:
    return [
        MemberOut(
            user_id=member.user_id,
            sign_in_identifier=identifier,
            role=member.role,
            state=member.state,
            joined_at=member.joined_at,
            removed_at=member.removed_at,
        )
        for member, identifier in WorkspaceV1Service(session).members(principal)
    ]


@router.get("/workspace/access-requests", response_model=list[AccessRequestOut])
def access_requests(
    principal: PrincipalDep,
    session: SessionDep,
    status_filter: Annotated[
        Literal["pending", "approved", "rejected"] | None, Query(alias="status")
    ] = None,
) -> list[AccessRequestOut]:
    return [
        request_out(item, requester)
        for item, requester in WorkspaceV1Service(session).access_requests(principal, status_filter)
    ]


@router.post("/workspace/access-requests/{request_id}/approve", response_model=AccessRequestOut)
def approve(request_id: int, principal: PrincipalDep, session: SessionDep) -> AccessRequestOut:
    return request_out(*WorkspaceV1Service(session).decide(principal, request_id, "approved"))


@router.post("/workspace/access-requests/{request_id}/reject", response_model=AccessRequestOut)
def reject(request_id: int, principal: PrincipalDep, session: SessionDep) -> AccessRequestOut:
    return request_out(*WorkspaceV1Service(session).decide(principal, request_id, "rejected"))


@router.post(
    "/access-requests", response_model=AccessRequestOut, status_code=status.HTTP_201_CREATED
)
def create_access_request(principal: PrincipalDep, session: SessionDep) -> AccessRequestOut:
    created = WorkspaceV1Service(session).create_request(principal)
    return request_out(created, principal.sign_in_identifier)


@router.get("/access-requests/mine", response_model=AccessRequestOut | None)
def my_access_request(principal: PrincipalDep, session: SessionDep) -> AccessRequestOut | None:
    latest = WorkspaceV1Service(session).my_request(principal)
    return None if latest is None else request_out(latest, principal.sign_in_identifier)


def history_service(session: Session, v1: V1Runtime) -> QueryHistoryService:
    if v1.codec is None:
        raise HistoryStorageNotConfigured()
    return QueryHistoryService(session, v1.codec)


@router.post("/queries", response_model=QueryDetailOut, status_code=status.HTTP_201_CREATED)
def submit_question(
    body: QuestionIn, principal: PrincipalDep, request: Request, v1: RuntimeDep
) -> QueryDetailOut:
    if v1.codec is None:
        raise HistoryStorageNotConfigured()
    database: ApplicationDatabase = request.app.state.application_database
    with database.session() as session:
        access = WorkspaceV1Service(session).require_member(principal)
    outcome = ReadOnlyQueryService(
        database, v1.target, v1.targets.limits(), provider=v1.provider, codec=v1.codec
    ).submit(user_id=principal.user_id, workspace_id=access.workspace_id, question=body.question)
    with database.session() as session:
        access = WorkspaceV1Service(session).require_member(principal)
        return detail_out(history_service(session, v1).get(access, outcome.query_record_id))


@router.get("/queries", response_model=QueryPageOut)
def list_queries(
    principal: PrincipalDep,
    session: SessionDep,
    v1: RuntimeDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    before: Annotated[int | None, Query(ge=1)] = None,
) -> QueryPageOut:
    access = WorkspaceV1Service(session).require_member(principal)
    entries = history_service(session, v1).list(access, limit=limit + 1, before_id=before)
    page = entries[:limit]
    return QueryPageOut(
        items=[summary_out(entry) for entry in page],
        next_before=page[-1].row.query_record_id if len(entries) > limit else None,
    )


@router.get("/queries/{query_id}", response_model=QueryDetailOut)
def get_query(
    query_id: int, principal: PrincipalDep, session: SessionDep, v1: RuntimeDep
) -> QueryDetailOut:
    access = WorkspaceV1Service(session).require_member(principal)
    return detail_out(history_service(session, v1).get(access, query_id))
