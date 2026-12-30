from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Membership, User, Workspace


class WorkspaceRepository:
    """Workspace and membership persistence. Never commits; callers own the transaction.

    Identifiers passed here must come from trusted server-side context (authenticated
    identity, validated route parameters), never from client-supplied role claims.
    """

    def __init__(self, session: Session) -> None:
        self.session = session

    def create_user(self, *, sign_in_identifier: str, password_hash: str) -> int:
        user = User(sign_in_identifier=sign_in_identifier, password_hash=password_hash)
        self.session.add(user)
        self.session.flush()
        return user.user_id

    def create_workspace(self, *, name: str, owner_id: int) -> int:
        # The database trigger creates the Owner membership in the same transaction.
        workspace = Workspace(name=name, owner_id=owner_id)
        self.session.add(workspace)
        self.session.flush()
        return workspace.workspace_id

    def add_regular_member(self, *, workspace_id: int, user_id: int) -> None:
        self.session.add(
            Membership(workspace_id=workspace_id, user_id=user_id, role="regular_user")
        )
        self.session.flush()

    def remove_member(self, *, workspace_id: int, user_id: int, removed_at: datetime) -> bool:
        result = self.session.execute(
            update(Membership)
            .where(
                Membership.workspace_id == workspace_id,
                Membership.user_id == user_id,
                Membership.state == "active",
            )
            .values(state="removed", removed_at=removed_at)
        )
        return result.rowcount == 1

    def active_role(self, *, workspace_id: int, user_id: int) -> str | None:
        return self.session.execute(
            select(Membership.role).where(
                Membership.workspace_id == workspace_id,
                Membership.user_id == user_id,
                Membership.state == "active",
            )
        ).scalar_one_or_none()
