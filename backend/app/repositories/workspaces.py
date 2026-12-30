from datetime import datetime

from sqlalchemy import func, select, update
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


class WorkspaceNotConfigured(Exception):
    """V1 expects exactly one workspace in the application database (seeded)."""

    code = "workspace_not_configured"

    def __init__(self) -> None:
        super().__init__("The workspace has not been configured.")


class MembershipConflict(Exception):
    code = "membership_conflict"

    def __init__(self) -> None:
        super().__init__("The user is already an active member.")


def single_workspace(session: Session) -> Workspace:
    workspaces = session.execute(select(Workspace).limit(2)).scalars().all()
    if len(workspaces) != 1:
        raise WorkspaceNotConfigured()
    return workspaces[0]


def find_user_id(session: Session, sign_in_identifier: str) -> int | None:
    return session.execute(
        select(User.user_id).where(
            func.lower(User.sign_in_identifier) == sign_in_identifier.lower()
        )
    ).scalar_one_or_none()


def list_users(session: Session) -> list[tuple[int, str]]:
    return [tuple(row) for row in session.execute(
        select(User.user_id, User.sign_in_identifier).order_by(User.user_id)
    )]


def list_members(session: Session, workspace_id: int) -> list[Membership]:
    return list(session.execute(
        select(Membership)
        .where(Membership.workspace_id == workspace_id)
        .order_by(Membership.joined_at, Membership.user_id)
    ).scalars())


def activate_regular_member(session: Session, *, workspace_id: int, user_id: int) -> None:
    """Add a Regular User, or reactivate a removed one. Rejects already-active members."""
    existing = session.execute(
        select(Membership.state).where(
            Membership.workspace_id == workspace_id, Membership.user_id == user_id
        )
    ).scalar_one_or_none()
    if existing == "active":
        raise MembershipConflict()
    if existing is None:
        WorkspaceRepository(session).add_regular_member(workspace_id=workspace_id, user_id=user_id)
        return
    session.execute(
        update(Membership)
        .where(Membership.workspace_id == workspace_id, Membership.user_id == user_id)
        .values(state="active", removed_at=None)
    )
