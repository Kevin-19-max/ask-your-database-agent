from __future__ import annotations

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    FetchedValue,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    Text,
    and_,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import SQLITE_IDENTITY, Base, BigInt, CreatedAt, IdentityKey, Timestamp
from app.models.identity import User, Workspace


class DatabaseConnection(Base):
    __tablename__ = "database_connections"
    __mapper_args__ = {"eager_defaults": True}
    __table_args__ = (
        CheckConstraint("configuration_version > 0"),
        CheckConstraint("btrim(host) <> ''"),
        CheckConstraint("port BETWEEN 1 AND 65535"),
        CheckConstraint("btrim(database_name) <> ''"),
        CheckConstraint("btrim(owner_username) <> ''"),
        CheckConstraint("octet_length(owner_password_encrypted) > 0"),
        CheckConstraint("btrim(readonly_username) <> ''"),
        CheckConstraint("octet_length(readonly_password_encrypted) > 0"),
        CheckConstraint("status IN ('not_configured','testing','connected','failed','unavailable')"),
        CheckConstraint("(readonly_username IS NULL) = (readonly_password_encrypted IS NULL)"),
        CheckConstraint("NOT fallback_opt_in OR readonly_username IS NULL"),
    )

    workspace_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.workspaces.workspace_id", ondelete="RESTRICT"), primary_key=True
    )
    configuration_version: Mapped[BigInt] = mapped_column(
        server_default=text("1"), server_onupdate=FetchedValue()
    )
    host: Mapped[str] = mapped_column(Text)
    port: Mapped[int] = mapped_column(Integer)
    database_name: Mapped[str] = mapped_column(Text)
    owner_username: Mapped[str] = mapped_column(Text)
    owner_password_encrypted: Mapped[bytes] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    readonly_username: Mapped[str | None] = mapped_column(Text)
    readonly_password_encrypted: Mapped[bytes | None] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    fallback_opt_in: Mapped[bool] = mapped_column(
        Boolean, server_default=text("false"), server_onupdate=FetchedValue()
    )
    status: Mapped[str] = mapped_column(Text)
    last_checked_at: Mapped[Timestamp | None]
    error_code: Mapped[str | None] = mapped_column(Text)
    workspace: Mapped[Workspace] = relationship(viewonly=True, lazy="raise")


class Invitation(Base):
    __tablename__ = "invitations"
    __table_args__ = (
        CheckConstraint("octet_length(key_hash) = 32"),
        Index(
            "invitations_one_active", "workspace_id", unique=True,
            postgresql_where=text("active"), sqlite_where=text("active"),
        ),
        Index("invitations_workspace", "workspace_id"),
        SQLITE_IDENTITY,
    )

    invitation_id: Mapped[IdentityKey]
    workspace_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.workspaces.workspace_id", ondelete="RESTRICT")
    )
    key_hash: Mapped[bytes] = mapped_column(
        LargeBinary, unique=True, deferred=True, deferred_raiseload=True
    )
    created_at: Mapped[CreatedAt]
    active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    workspace: Mapped[Workspace] = relationship(viewonly=True, lazy="raise")


class AccessRequest(Base):
    __tablename__ = "access_requests"
    __table_args__ = (
        ForeignKeyConstraint(
            ["workspace_id", "decider_id"],
            ["application.workspaces.workspace_id", "application.workspaces.owner_id"],
            ondelete="RESTRICT",
        ),
        CheckConstraint("status IN ('pending','approved','rejected')"),
        CheckConstraint(
            "(status = 'pending' AND decided_at IS NULL AND decider_id IS NULL) OR "
            "(status <> 'pending' AND decided_at IS NOT NULL "
            "AND decided_at >= requested_at AND decider_id IS NOT NULL)"
        ),
        Index(
            "requests_one_pending", "workspace_id", "user_id", unique=True,
            postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'"),
        ),
        SQLITE_IDENTITY,
    )

    access_request_id: Mapped[IdentityKey]
    workspace_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.workspaces.workspace_id", ondelete="RESTRICT")
    )
    user_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.users.user_id", ondelete="RESTRICT")
    )
    status: Mapped[str] = mapped_column(Text, server_default=text("'pending'"))
    requested_at: Mapped[CreatedAt]
    decided_at: Mapped[Timestamp | None]
    decider_id: Mapped[BigInt | None]
    workspace: Mapped[Workspace] = relationship(
        foreign_keys=[workspace_id], viewonly=True, lazy="raise"
    )
    requester: Mapped[User] = relationship(viewonly=True, lazy="raise")
    deciding_workspace: Mapped[Workspace | None] = relationship(
        primaryjoin=lambda: and_(
            AccessRequest.workspace_id == Workspace.workspace_id,
            AccessRequest.decider_id == Workspace.owner_id,
        ),
        foreign_keys=lambda: [AccessRequest.workspace_id, AccessRequest.decider_id],
        viewonly=True,
        lazy="raise",
    )


Index("requests_user", AccessRequest.user_id, AccessRequest.requested_at.desc())
Index(
    "requests_workspace", AccessRequest.workspace_id,
    AccessRequest.status, AccessRequest.requested_at.desc(),
)
