"""V1 workspace operations: one seeded workspace, membership and access requests."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from sqlalchemy.orm import Session

from app.database.logging import correlation_id
from app.identity import Principal
from app.models import AccessRequest, Membership
from app.repositories.access_requests import AccessRequestRepository, Decision
from app.repositories.audit import AuditEventRepository
from app.repositories.workspaces import (
    MembershipConflict,
    WorkspaceRepository,
    activate_regular_member,
    list_members,
    list_users,
    single_workspace,
)
from app.services.authorization import WorkspaceAccess, WorkspaceAuthorizer

Role = Literal["owner", "regular_user", "applicant"]


class ResourceNotFound(Exception):
    code = "not_found"

    def __init__(self) -> None:
        super().__init__("The requested item was not found.")


class AccessRequestConflict(Exception):
    code = "access_request_conflict"

    def __init__(self, reason: str) -> None:
        super().__init__("The access request cannot be created or changed in its current state.")
        self.reason = reason


@dataclass(frozen=True)
class WorkspaceContext:
    workspace_id: int
    name: str
    role: Role


def audit(session: Session, event_type: str, *, workspace_id: int, actor_id: int) -> None:
    AuditEventRepository(session).append(
        event_type=event_type,
        correlation_id=correlation_id.get() or uuid4(),
        workspace_id=workspace_id,
        actor_id=actor_id,
    )


class WorkspaceV1Service:
    """All role decisions use the server-resolved principal and active membership rows."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def context(self, principal: Principal) -> WorkspaceContext:
        workspace = single_workspace(self.session)
        role = WorkspaceRepository(self.session).active_role(
            workspace_id=workspace.workspace_id, user_id=principal.user_id
        )
        return WorkspaceContext(workspace.workspace_id, workspace.name, role or "applicant")

    def require_member(self, principal: Principal) -> WorkspaceAccess:
        workspace = single_workspace(self.session)
        return WorkspaceAuthorizer(self.session).require_member(
            user_id=principal.user_id, workspace_id=workspace.workspace_id
        )

    def require_owner(self, principal: Principal) -> WorkspaceAccess:
        workspace = single_workspace(self.session)
        return WorkspaceAuthorizer(self.session).require_owner(
            user_id=principal.user_id, workspace_id=workspace.workspace_id
        )

    def members(self, principal: Principal) -> list[tuple[Membership, str]]:
        access = self.require_owner(principal)
        identifiers = dict(list_users(self.session))
        return [
            (member, identifiers[member.user_id])
            for member in list_members(self.session, access.workspace_id)
        ]

    def access_requests(
        self, principal: Principal, status: str | None
    ) -> list[tuple[AccessRequest, str]]:
        access = self.require_owner(principal)
        return AccessRequestRepository(self.session).list_for_workspace(
            workspace_id=access.workspace_id, status=status
        )

    def decide(
        self, principal: Principal, request_id: int, decision: Decision
    ) -> tuple[AccessRequest, str]:
        access = self.require_owner(principal)
        repository = AccessRequestRepository(self.session)
        pending = repository.get_pending(workspace_id=access.workspace_id, request_id=request_id)
        if pending is None:
            raise ResourceNotFound()
        if decision == "approved":
            try:
                activate_regular_member(
                    self.session, workspace_id=access.workspace_id, user_id=pending.user_id
                )
            except MembershipConflict:
                raise AccessRequestConflict("already_member") from None
        decided = repository.decide(
            workspace_id=access.workspace_id,
            request_id=request_id,
            decision=decision,
            decider_id=principal.user_id,
            decided_at=datetime.now(timezone.utc),
        )
        if not decided:
            # Another transaction already decided this request. Roll back membership changes.
            raise AccessRequestConflict("already_decided")
        audit(
            self.session,
            f"access_request_{decision}",
            workspace_id=access.workspace_id,
            actor_id=principal.user_id,
        )
        self.session.flush()
        self.session.refresh(pending)
        return pending, dict(list_users(self.session))[pending.user_id]

    def create_request(self, principal: Principal) -> AccessRequest:
        context = self.context(principal)
        if context.role != "applicant":
            raise AccessRequestConflict("already_member")
        repository = AccessRequestRepository(self.session)
        latest = repository.latest_for_user(
            workspace_id=context.workspace_id, user_id=principal.user_id
        )
        if latest is not None and latest.status == "pending":
            raise AccessRequestConflict("already_pending")
        request_id = repository.create(workspace_id=context.workspace_id, user_id=principal.user_id)
        audit(
            self.session,
            "access_request_created",
            workspace_id=context.workspace_id,
            actor_id=principal.user_id,
        )
        created = repository.latest_for_user(
            workspace_id=context.workspace_id, user_id=principal.user_id
        )
        assert created is not None and created.access_request_id == request_id
        return created

    def my_request(self, principal: Principal) -> AccessRequest | None:
        workspace = single_workspace(self.session)
        return AccessRequestRepository(self.session).latest_for_user(
            workspace_id=workspace.workspace_id, user_id=principal.user_id
        )
