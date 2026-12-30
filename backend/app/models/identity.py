from __future__ import annotations

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import SQLITE_IDENTITY, Base, BigInt, CreatedAt, IdentityKey, Timestamp


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("btrim(sign_in_identifier) <> ''"),
        CheckConstraint("password_hash LIKE '$argon2id$%' OR password_hash LIKE '$2b$%'"),
        SQLITE_IDENTITY,
    )

    user_id: Mapped[IdentityKey]
    sign_in_identifier: Mapped[str] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text, deferred=True, deferred_raiseload=True)
    created_at: Mapped[CreatedAt]


Index("users_sign_in_unique", func.lower(User.sign_in_identifier), unique=True)


class Workspace(Base):
    __tablename__ = "workspaces"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''"),
        CheckConstraint("state IN ('pending_connection', 'active')"),
        UniqueConstraint("workspace_id", "owner_id"),
        Index("workspaces_owner", "owner_id"),
        SQLITE_IDENTITY,
    )

    workspace_id: Mapped[IdentityKey]
    name: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.users.user_id", ondelete="RESTRICT")
    )
    state: Mapped[str] = mapped_column(Text, server_default=text("'pending_connection'"))
    created_at: Mapped[CreatedAt]
    owner: Mapped[User] = relationship(viewonly=True, lazy="raise")
    memberships: Mapped[list[Membership]] = relationship(viewonly=True, lazy="raise")


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'regular_user')"),
        CheckConstraint("state IN ('active', 'removed')"),
        CheckConstraint(
            "(state = 'active' AND removed_at IS NULL) OR "
            "(state = 'removed' AND removed_at IS NOT NULL AND removed_at >= joined_at)"
        ),
        CheckConstraint("role <> 'owner' OR state = 'active'"),
        Index("memberships_user", "user_id", "state"),
        Index(
            "memberships_one_owner", "workspace_id", unique=True,
            postgresql_where=text("role = 'owner'"), sqlite_where=text("role = 'owner'"),
        ),
    )

    workspace_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.workspaces.workspace_id", ondelete="RESTRICT"), primary_key=True
    )
    user_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.users.user_id", ondelete="RESTRICT"), primary_key=True
    )
    role: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(Text, server_default=text("'active'"))
    joined_at: Mapped[CreatedAt]
    removed_at: Mapped[Timestamp | None]
    workspace: Mapped[Workspace] = relationship(viewonly=True, lazy="raise")
    user: Mapped[User] = relationship(viewonly=True, lazy="raise")
