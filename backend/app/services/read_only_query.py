"""SELECT-only query workflow with history (SRS 4.9).

Order of operations: authorize the requester, persist the history record (if that fails,
nothing executes — FR-075), obtain SQL from the server-side generator, apply the read-only
policy, execute against the configured target, then record the outcome and capped result.
The LLM never receives credentials or a database handle, and clients never supply SQL.
"""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Protocol
from uuid import uuid4

from app.database.session import ApplicationDatabase
from app.history.codec import HistoryCodec
from app.repositories.query_history import QueryHistoryRepository
from app.services.authorization import WorkspaceAuthorizer
from app.targets.base import (
    QueryLimits,
    ReadOnlyResult,
    TargetDatabaseAdapter,
    TargetDatabaseError,
    TargetQueryRejected,
    TargetQueryTimeout,
)
from app.targets.sql_policy import validate_read_only_sql

TargetResolver = Callable[[int], TargetDatabaseAdapter]
MAX_QUESTION_LENGTH = 2000


class SqlGenerator(Protocol):
    """Server-side question-to-SQL generation. Returns None when no SQL can be produced."""

    def generate(self, question: str) -> str | None: ...


class DemoSqlGenerator:
    """Exact question matches for the local sample schema. Never interpolate user input."""

    statements = {
        "Which products are in stock?": (
            "SELECT name, units_in_stock FROM products WHERE units_in_stock > 0 ORDER BY name"
        ),
        "Which products are out of stock?": (
            "SELECT name, category FROM products WHERE units_in_stock = 0 ORDER BY name"
        ),
        "Where are our customers located?": "SELECT name, country FROM customers ORDER BY country, name",
        "How many orders are there by status?": (
            "SELECT status, COUNT(*) AS orders FROM orders GROUP BY status ORDER BY status"
        ),
    }

    def generate(self, question: str) -> str | None:
        return self.statements.get(question)


class UnavailableSqlGenerator:
    """V1 default: generation (LangGraph) is not implemented, so nothing is generated."""

    def generate(self, question: str) -> str | None:
        return None


@dataclass(frozen=True)
class QueryOutcome:
    query_record_id: int
    status: str
    error_code: str | None


def encode_cell(value: object) -> dict[str, object]:
    """Typed cell matching the frontend CellValue model; numbers stay exact strings."""
    if value is None:
        return {"kind": "null"}
    if isinstance(value, bytes):
        return {"kind": "binary", "byteSize": len(value)}
    if isinstance(value, bool):
        return {"kind": "boolean", "value": value}
    if isinstance(value, (int, float)):
        return {"kind": "number", "value": repr(value) if isinstance(value, float) else str(value)}
    text = str(value)
    return {"kind": "empty"} if text == "" else {"kind": "text", "value": text}


def encode_result(result: ReadOnlyResult) -> bytes:
    return json.dumps(
        {
            "columns": list(result.columns),
            "rows": [[encode_cell(value) for value in row] for row in result.rows],
        },
        separators=(",", ":"),
    ).encode("utf-8")


class ReadOnlyQueryService:
    def __init__(
        self,
        database: ApplicationDatabase,
        resolve_target: TargetResolver,
        limits: QueryLimits,
        *,
        generator: SqlGenerator,
        codec: HistoryCodec,
    ) -> None:
        self.database = database
        self.resolve_target = resolve_target
        self.limits = limits
        self.generator = generator
        self.codec = codec

    def submit(self, *, user_id: int, workspace_id: int, question: str) -> QueryOutcome:
        question = question.strip()
        if not question or len(question) > MAX_QUESTION_LENGTH:
            raise ValueError("Question must be between 1 and 2000 characters")
        with self.database.session() as session:
            WorkspaceAuthorizer(session).require_member(user_id=user_id, workspace_id=workspace_id)
            record_id = QueryHistoryRepository(session).create(
                request_id=uuid4(),
                workspace_id=workspace_id,
                user_id=user_id,
                question=self.codec.encode(question.encode("utf-8")),
            )
        sql = self.generator.generate(question)
        if sql is None:
            return self._finish(record_id, "not_generated", error_code="sql_not_generated")
        stored_sql = self.codec.encode(sql.encode("utf-8"))
        try:
            statement = validate_read_only_sql(sql)
        except TargetQueryRejected as rejection:
            return self._finish(record_id, "blocked", sql=stored_sql, error_code=rejection.code)
        started = datetime.now(timezone.utc)
        clock = time.monotonic()
        try:
            result = self.resolve_target(workspace_id).execute_read_only(statement, self.limits)
        except TargetDatabaseError as error:
            status = (
                "timed_out"
                if isinstance(error, TargetQueryTimeout)
                else "blocked"
                if isinstance(error, TargetQueryRejected)
                else "failed"
            )
            return self._finish(
                record_id,
                status,
                sql=stored_sql,
                error_code=error.code,
                started=started,
                duration_ms=int((time.monotonic() - clock) * 1000),
            )
        with self.database.session() as session:
            history = QueryHistoryRepository(session)
            history.finish(
                query_record_id=record_id,
                status="succeeded",
                operation="select",
                sql=stored_sql,
                started_at=started,
                finished_at=datetime.now(timezone.utc),
                duration_ms=result.duration_ms,
            )
            history.store_result(
                query_record_id=record_id,
                payload=self.codec.encode(encode_result(result)),
                row_count=result.row_count,
                truncated=result.truncated,
                truncation_reason=result.truncation_reason,
            )
        return QueryOutcome(record_id, "succeeded", None)

    def _finish(
        self,
        record_id: int,
        status: str,
        *,
        sql: bytes | None = None,
        error_code: str | None = None,
        started: datetime | None = None,
        duration_ms: int | None = None,
    ) -> QueryOutcome:
        with self.database.session() as session:
            QueryHistoryRepository(session).finish(
                query_record_id=record_id,
                status=status,
                operation="select" if started is not None else None,
                sql=sql,
                error_code=error_code,
                started_at=started,
                finished_at=datetime.now(timezone.utc) if started is not None else None,
                duration_ms=duration_ms,
            )
        return QueryOutcome(record_id, status, error_code)
