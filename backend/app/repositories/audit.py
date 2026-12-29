from uuid import UUID

from sqlalchemy import insert
from sqlalchemy.orm import Session

from app.models import AuditEvent


class AuditEventRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def append(
        self,
        *,
        event_type: str,
        correlation_id: UUID,
        workspace_id: int | None = None,
        actor_id: int | None = None,
    ) -> None:
        if not event_type.strip():
            raise ValueError("Audit event type is required")
        self.session.execute(
            insert(AuditEvent.__table__).inline().values(
                event_type=event_type,
                correlation_id=correlation_id,
                workspace_id=workspace_id,
                actor_id=actor_id,
            )
        )
