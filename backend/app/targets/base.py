from dataclasses import dataclass
from typing import Literal, Protocol

from app.targets.schema import SchemaReader

TruncationReason = Literal["row_limit", "byte_limit", "both"]


@dataclass(frozen=True)
class QueryLimits:
    """SRS result caps: about 1,000 rows / 5 MB, plus a per-statement time limit."""

    max_rows: int = 1000
    max_bytes: int = 5 * 1024 * 1024
    timeout_ms: int = 30000

    def __post_init__(self) -> None:
        if self.max_rows < 1 or self.max_bytes < 1 or self.timeout_ms < 1:
            raise ValueError("Query limits must be positive")


@dataclass(frozen=True)
class ReadOnlyResult:
    columns: tuple[str, ...]
    rows: tuple[tuple[object, ...], ...]
    truncated: bool
    truncation_reason: TruncationReason | None
    duration_ms: int

    @property
    def row_count(self) -> int:
        return len(self.rows)


class TargetDatabaseError(Exception):
    """Base target error. Messages are fixed, safe text: no SQL, driver output or paths."""

    code = "target_database_error"
    message = "The query could not be completed."

    def __init__(self, reason: str | None = None) -> None:
        super().__init__(self.message)
        self.reason = reason


class TargetQueryRejected(TargetDatabaseError):
    code = "target_query_rejected"
    message = "The query was rejected by the read-only policy."


class TargetQueryTimeout(TargetDatabaseError):
    code = "target_query_timeout"
    message = "The query exceeded the time limit."


class TargetUnavailable(TargetDatabaseError):
    code = "target_unavailable"
    message = "The target database is not available."


class TargetQueryFailed(TargetDatabaseError):
    code = "target_query_failed"
    message = "The query failed on the target database."


class TargetProviderNotImplemented(TargetDatabaseError):
    code = "target_provider_not_implemented"
    message = "This target database provider is not implemented yet."


class TargetDatabaseAdapter(SchemaReader, Protocol):
    """Read-only target access. Implementations must enforce read-only at the database level."""

    dialect: str

    def check_connection(self) -> None: ...

    def execute_read_only(self, sql: str, limits: QueryLimits) -> ReadOnlyResult: ...
