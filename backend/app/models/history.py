from __future__ import annotations

from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    FetchedValue,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    LargeBinary,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import SQLITE_IDENTITY, Base, BigInt, CreatedAt, IdentityKey, Timestamp
from app.models.identity import Membership, Workspace


class QueryRecord(Base):
    __tablename__ = "query_records"
    __table_args__ = (
        ForeignKeyConstraint(
            ["workspace_id", "user_id"],
            ["application.memberships.workspace_id", "application.memberships.user_id"],
            ondelete="RESTRICT",
        ),
        UniqueConstraint("workspace_id", "query_record_id", "user_id"),
        CheckConstraint("octet_length(question_encrypted) > 0"),
        CheckConstraint("octet_length(sql_encrypted) > 0"),
        CheckConstraint("operation IN ('select','insert','update','delete')"),
        CheckConstraint(
            "status IN ('in_progress','awaiting_confirmation','cancelled','expired','succeeded',"
            "'not_generated','blocked','denied','failed','timed_out','outcome_unknown')"
        ),
        CheckConstraint("duration_ms >= 0"),
        CheckConstraint("execution_started_at IS NULL OR execution_started_at >= submitted_at"),
        CheckConstraint(
            "execution_finished_at IS NULL OR (execution_started_at IS NOT NULL "
            "AND execution_finished_at >= execution_started_at)"
        ),
        Index("history_user", "user_id"),
        SQLITE_IDENTITY,
    )

    query_record_id: Mapped[IdentityKey]
    request_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), unique=True)
    workspace_id: Mapped[BigInt]
    user_id: Mapped[BigInt]
    question_encrypted: Mapped[bytes] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    sql_encrypted: Mapped[bytes | None] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    operation: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default=text("'in_progress'"))
    error_code: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[CreatedAt]
    execution_started_at: Mapped[Timestamp | None]
    execution_finished_at: Mapped[Timestamp | None]
    duration_ms: Mapped[BigInt | None]
    membership: Mapped[Membership] = relationship(viewonly=True, lazy="raise")
    result: Mapped[QueryResult | None] = relationship(viewonly=True, lazy="raise")
    confirmation: Mapped[WriteConfirmation | None] = relationship(viewonly=True, lazy="raise")


Index(
    "history_workspace", QueryRecord.workspace_id,
    QueryRecord.submitted_at.desc(), QueryRecord.query_record_id.desc(),
)
Index(
    "history_requester", QueryRecord.workspace_id, QueryRecord.user_id,
    QueryRecord.submitted_at.desc(), QueryRecord.query_record_id.desc(),
)


class QueryResult(Base):
    __tablename__ = "query_results"
    __table_args__ = (
        CheckConstraint("octet_length(result_encrypted) > 0"),
        CheckConstraint("row_count >= 0"),
        CheckConstraint("stored_bytes >= 0"),
        CheckConstraint("truncation_reason IN ('row_limit','byte_limit','both')"),
        CheckConstraint("truncated = (truncation_reason IS NOT NULL)"),
    )

    query_record_id: Mapped[BigInt] = mapped_column(
        ForeignKey("application.query_records.query_record_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    result_encrypted: Mapped[bytes] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    row_count: Mapped[BigInt]
    stored_bytes: Mapped[BigInt]
    truncated: Mapped[bool] = mapped_column(Boolean)
    truncation_reason: Mapped[str | None] = mapped_column(Text)
    query_record: Mapped[QueryRecord] = relationship(viewonly=True, lazy="raise")


class WriteConfirmation(Base):
    __tablename__ = "write_confirmations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["workspace_id", "owner_id"],
            ["application.workspaces.workspace_id", "application.workspaces.owner_id"],
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["workspace_id", "query_record_id", "owner_id"],
            ["application.query_records.workspace_id", "application.query_records.query_record_id",
             "application.query_records.user_id"],
            ondelete="RESTRICT",
        ),
        CheckConstraint("configuration_version > 0"),
        CheckConstraint("octet_length(statement_encrypted) > 0"),
        CheckConstraint("operation IN ('insert','update','delete')"),
        CheckConstraint("octet_length(target_table_encrypted) > 0"),
        CheckConstraint("previewed_count >= 0"),
        CheckConstraint("octet_length(sample_encrypted) > 0"),
        CheckConstraint("decision IN ('pending','confirmed','cancelled','expired')"),
        CheckConstraint("expires_at > created_at"),
        CheckConstraint(
            "(decision = 'pending' AND decided_at IS NULL) OR "
            "(decision <> 'pending' AND decided_at IS NOT NULL AND decided_at >= created_at)"
        ),
        CheckConstraint(
            "decision <> 'confirmed' OR "
            "(decided_at < expires_at AND (NOT bulk OR bulk_confirmed_at IS NOT NULL))"
        ),
        CheckConstraint(
            "bulk_confirmed_at IS NULL OR "
            "(bulk AND bulk_confirmed_at >= created_at AND bulk_confirmed_at < expires_at)"
        ),
        CheckConstraint("decision = 'pending' OR sample_encrypted IS NULL"),
        Index("confirmations_workspace", "workspace_id", "owner_id"),
        Index(
            "confirmations_expiry", "expires_at", postgresql_where=text("decision = 'pending'"),
            sqlite_where=text("decision = 'pending'"),
        ),
    )

    confirmation_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True)
    query_record_id: Mapped[BigInt] = mapped_column(unique=True)
    workspace_id: Mapped[BigInt]
    owner_id: Mapped[BigInt]
    configuration_version: Mapped[BigInt]
    statement_encrypted: Mapped[bytes] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    operation: Mapped[str] = mapped_column(Text)
    target_table_encrypted: Mapped[bytes] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True
    )
    previewed_count: Mapped[BigInt]
    sample_encrypted: Mapped[bytes | None] = mapped_column(
        LargeBinary, deferred=True, deferred_raiseload=True, server_onupdate=FetchedValue()
    )
    bulk: Mapped[bool] = mapped_column(Boolean)
    bulk_confirmed_at: Mapped[Timestamp | None]
    created_at: Mapped[CreatedAt]
    expires_at: Mapped[Timestamp]
    decision: Mapped[str] = mapped_column(Text, server_default=text("'pending'"))
    decided_at: Mapped[Timestamp | None]
    workspace: Mapped[Workspace] = relationship(
        foreign_keys=lambda: [WriteConfirmation.workspace_id, WriteConfirmation.owner_id],
        viewonly=True,
        lazy="raise",
    )
    query_record: Mapped[QueryRecord] = relationship(
        foreign_keys=lambda: [
            WriteConfirmation.workspace_id,
            WriteConfirmation.query_record_id,
            WriteConfirmation.owner_id,
        ],
        viewonly=True,
        lazy="raise",
    )
