from dataclasses import dataclass
from typing import Literal

from sqlalchemy.orm import Session

from app.repositories.workspaces import WorkspaceRepository

WorkspaceRole = Literal["owner", "regular_user"]


class WorkspaceAccessDenied(Exception):
    """Generic denial: never reveals whether the workspace exists or why access failed."""

    code = "workspace_access_denied"

    def __init__(self) -> None:
        super().__init__("You do not have access to this workspace.")


@dataclass(frozen=True)
class WorkspaceAccess:
    workspace_id: int
    user_id: int
    role: WorkspaceRole


class WorkspaceAuthorizer:
    """Backend workspace authorization based on active membership in the application database.

    `user_id` must be the authenticated identity established by the server. Authentication is
    not implemented yet, so no HTTP route may call this with a client-supplied user id.
    """

    def __init__(self, session: Session) -> None:
        self.memberships = WorkspaceRepository(session)

    def require_member(self, *, user_id: int, workspace_id: int) -> WorkspaceAccess:
        role = self.memberships.active_role(workspace_id=workspace_id, user_id=user_id)
        if role not in ("owner", "regular_user"):
            raise WorkspaceAccessDenied()
        return WorkspaceAccess(workspace_id=workspace_id, user_id=user_id, role=role)

    def require_owner(self, *, user_id: int, workspace_id: int) -> WorkspaceAccess:
        access = self.require_member(user_id=user_id, workspace_id=workspace_id)
        if access.role != "owner":
            raise WorkspaceAccessDenied()
        return access
