from datetime import datetime
from typing import Literal

from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from app.models import AccessRequest, User

Decision = Literal["approved", "rejected"]


class AccessRequestRepository:
    """Access requests scoped to a trusted workspace id. Never commits."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def create(self, *, workspace_id: int, user_id: int) -> int:
        return self.session.execute(
            insert(AccessRequest)
            .values(workspace_id=workspace_id, user_id=user_id)
            .returning(AccessRequest.access_request_id)
        ).scalar_one()

    def latest_for_user(self, *, workspace_id: int, user_id: int) -> AccessRequest | None:
        return self.session.execute(
            select(AccessRequest)
            .where(AccessRequest.workspace_id == workspace_id, AccessRequest.user_id == user_id)
            .order_by(AccessRequest.access_request_id.desc())
            .limit(1)
        ).scalar_one_or_none()

    def list_for_workspace(
        self, *, workspace_id: int, status: str | None = None
    ) -> list[tuple[AccessRequest, str]]:
        statement = (
            select(AccessRequest, User.sign_in_identifier)
            .join(User, User.user_id == AccessRequest.user_id)
            .where(AccessRequest.workspace_id == workspace_id)
            .order_by(AccessRequest.requested_at.desc(), AccessRequest.access_request_id.desc())
        )
        if status is not None:
            statement = statement.where(AccessRequest.status == status)
        return [tuple(row) for row in self.session.execute(statement)]

    def get_pending(self, *, workspace_id: int, request_id: int) -> AccessRequest | None:
        return self.session.execute(
            select(AccessRequest).where(
                AccessRequest.workspace_id == workspace_id,
                AccessRequest.access_request_id == request_id,
                AccessRequest.status == "pending",
            )
        ).scalar_one_or_none()

    def decide(
        self,
        *,
        workspace_id: int,
        request_id: int,
        decision: Decision,
        decider_id: int,
        decided_at: datetime,
    ) -> bool:
        result = self.session.execute(
            update(AccessRequest)
            .where(
                AccessRequest.workspace_id == workspace_id,
                AccessRequest.access_request_id == request_id,
                AccessRequest.status == "pending",
            )
            .values(status=decision, decider_id=decider_id, decided_at=decided_at)
        )
        return result.rowcount == 1
