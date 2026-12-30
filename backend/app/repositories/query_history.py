from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session, undefer

from app.models import QueryRecord, QueryResult, User


@dataclass(frozen=True)
class StoredResult:
    payload: bytes
    row_count: int
    truncated: bool
    truncation_reason: str | None


@dataclass(frozen=True)
class HistoryRow:
    query_record_id: int
    requester_id: int
    requester: str
    status: str
    operation: str | None
    error_code: str | None
    question: bytes
    sql: bytes | None
    submitted_at: datetime
    execution_started_at: datetime | None
    execution_finished_at: datetime | None
    duration_ms: int | None


class QueryHistoryRepository:
    """History persistence. Every read is scoped by workspace and, for Regular Users, by
    requester; callers pass `requester_id=None` only after verifying the Owner role."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def create(self, *, request_id: UUID, workspace_id: int, user_id: int, question: bytes) -> int:
        return self.session.execute(
            insert(QueryRecord)
            .values(
                request_id=request_id,
                workspace_id=workspace_id,
                user_id=user_id,
                question_encrypted=question,
            )
            .returning(QueryRecord.query_record_id)
        ).scalar_one()

    def finish(
        self,
        *,
        query_record_id: int,
        status: str,
        operation: str | None = None,
        sql: bytes | None = None,
        error_code: str | None = None,
        started_at: datetime | None = None,
        finished_at: datetime | None = None,
        duration_ms: int | None = None,
    ) -> None:
        self.session.execute(
            update(QueryRecord)
            .where(QueryRecord.query_record_id == query_record_id)
            .values(
                status=status,
                operation=operation,
                sql_encrypted=sql,
                error_code=error_code,
                execution_started_at=started_at,
                execution_finished_at=finished_at,
                duration_ms=duration_ms,
            )
        )

    def store_result(
        self,
        *,
        query_record_id: int,
        payload: bytes,
        row_count: int,
        truncated: bool,
        truncation_reason: str | None,
    ) -> None:
        self.session.execute(
            insert(QueryResult).values(
                query_record_id=query_record_id,
                result_encrypted=payload,
                row_count=row_count,
                stored_bytes=len(payload),
                truncated=truncated,
                truncation_reason=truncation_reason,
            )
        )

    def _select(self, workspace_id: int, requester_id: int | None):
        statement = (
            select(QueryRecord, User.sign_in_identifier)
            .join(User, User.user_id == QueryRecord.user_id)
            .options(undefer(QueryRecord.question_encrypted), undefer(QueryRecord.sql_encrypted))
            .where(QueryRecord.workspace_id == workspace_id)
        )
        if requester_id is not None:
            statement = statement.where(QueryRecord.user_id == requester_id)
        return statement

    @staticmethod
    def _row(record: QueryRecord, requester: str) -> HistoryRow:
        return HistoryRow(
            query_record_id=record.query_record_id,
            requester_id=record.user_id,
            requester=requester,
            status=record.status,
            operation=record.operation,
            error_code=record.error_code,
            question=record.question_encrypted,
            sql=record.sql_encrypted,
            submitted_at=record.submitted_at,
            execution_started_at=record.execution_started_at,
            execution_finished_at=record.execution_finished_at,
            duration_ms=record.duration_ms,
        )

    def list(
        self,
        *,
        workspace_id: int,
        requester_id: int | None,
        limit: int,
        before_id: int | None = None,
    ) -> list[HistoryRow]:
        statement = self._select(workspace_id, requester_id)
        if before_id is not None:
            statement = statement.where(QueryRecord.query_record_id < before_id)
        statement = statement.order_by(QueryRecord.query_record_id.desc()).limit(limit)
        return [
            self._row(record, requester) for record, requester in self.session.execute(statement)
        ]

    def get(
        self, *, workspace_id: int, requester_id: int | None, query_record_id: int
    ) -> tuple[HistoryRow, StoredResult | None] | None:
        found = self.session.execute(
            self._select(workspace_id, requester_id).where(
                QueryRecord.query_record_id == query_record_id
            )
        ).one_or_none()
        if found is None:
            return None
        result = self.session.execute(
            select(QueryResult)
            .options(undefer(QueryResult.result_encrypted))
            .where(QueryResult.query_record_id == query_record_id)
        ).scalar_one_or_none()
        stored = (
            None
            if result is None
            else StoredResult(
                payload=result.result_encrypted,
                row_count=result.row_count,
                truncated=result.truncated,
                truncation_reason=result.truncation_reason,
            )
        )
        return self._row(*found), stored
