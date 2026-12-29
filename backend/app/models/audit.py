from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, BigInt, CreatedAt, IdentityKey
from app.models.identity import User, Workspace


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (CheckConstraint("btrim(event_type) <> ''"), {"implicit_returning": False})

    audit_event_id: Mapped[IdentityKey]
    actor_id: Mapped[BigInt | None] = mapped_column(
        ForeignKey("application.users.user_id", ondelete="RESTRICT")
    )
    workspace_id: Mapped[BigInt | None] = mapped_column(
        ForeignKey("application.workspaces.workspace_id", ondelete="RESTRICT")
    )
    event_type: Mapped[str] = mapped_column(Text)
    occurred_at: Mapped[CreatedAt]
    correlation_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True))
    actor: Mapped[User | None] = relationship(viewonly=True, lazy="raise")
    workspace: Mapped[Workspace | None] = relationship(viewonly=True, lazy="raise")


Index("audit_workspace", AuditEvent.workspace_id, AuditEvent.occurred_at.desc())
Index("audit_actor", AuditEvent.actor_id, AuditEvent.occurred_at.desc())
