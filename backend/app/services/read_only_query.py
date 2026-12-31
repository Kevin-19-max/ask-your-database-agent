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
from uuid import uuid4

from app.agent.provider import SqlProvider
from app.agent.schema_mcp import retrieve_schema
from app.agent.workflow import MAX_QUESTION_LENGTH, Operations, State, run_question
from app.database.session import ApplicationDatabase
from app.history.codec import HistoryCodec
from app.repositories.query_history import QueryHistoryRepository
from app.services.authorization import WorkspaceAccessDenied, WorkspaceAuthorizer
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
        provider: SqlProvider,
        codec: HistoryCodec,
    ) -> None:
        self.database = database
        self.resolve_target = resolve_target
        self.limits = limits
        self.provider = provider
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
        operations = Operations(
            retrieve=lambda text: retrieve_schema(self.resolve_target(workspace_id), text),
            provider=self.provider,
            validate=validate_read_only_sql,
            execute=lambda statement: self._execute(user_id, workspace_id, statement),
            persist=lambda state: self._persist(record_id, state),
        )
        final = run_question(question, operations)
        return QueryOutcome(record_id, final["status"], final.get("error_code"))

    def _execute(self, user_id: int, workspace_id: int, statement: str) -> State:
        # Generation can take seconds. Do not hold a transaction during it, or rely on stale membership.
        try:
            with self.database.session() as session:
                WorkspaceAuthorizer(session).require_member(
                    user_id=user_id, workspace_id=workspace_id
                )
        except WorkspaceAccessDenied:
            return {"status": "denied", "error_code": "workspace_access_denied"}
        started = datetime.now(timezone.utc)
        clock = time.monotonic()
        try:
            result = self.resolve_target(workspace_id).execute_read_only(statement, self.limits)
        except TargetDatabaseError as error:
            status = "failed"
            if isinstance(error, TargetQueryTimeout):
                status = "timed_out"
            elif isinstance(error, TargetQueryRejected):
                status = "blocked"
            return {
                "status": status,
                "error_code": error.code,
                "started": started,
                "duration_ms": int((time.monotonic() - clock) * 1000),
            }
        return {
            "status": "succeeded",
            "result": result,
            "duration_ms": result.duration_ms,
            "started": started,
        }

    def _persist(self, record_id: int, state: State) -> None:
        sql = state.get("sql")
        result = state.get("result")
        started = state.get("started")
        with self.database.session() as session:
            history = QueryHistoryRepository(session)
            history.finish(
                query_record_id=record_id,
                status=state["status"],
                operation="select" if started is not None else None,
                sql=self.codec.encode(sql.encode("utf-8")) if sql else None,
                error_code=state.get("error_code"),
                started_at=started,
                finished_at=datetime.now(timezone.utc) if started is not None else None,
                duration_ms=state.get("duration_ms"),
            )
            if result is not None:
                history.store_result(
                    query_record_id=record_id,
                    payload=self.codec.encode(encode_result(result)),
                    row_count=result.row_count,
                    truncated=result.truncated,
                    truncation_reason=result.truncation_reason,
                )
