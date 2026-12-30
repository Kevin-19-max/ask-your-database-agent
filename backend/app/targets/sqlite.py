"""Read-only SQLite target adapter for local development.

Defence in depth, all enforced by SQLite itself rather than by prompt instructions:
  1. the file is opened with the URI parameter mode=ro (no writes through this handle);
  2. PRAGMA query_only=ON rejects any statement that would change the database;
  3. an authorizer evaluated during statement compilation allows only SELECT, column reads
     of non-internal tables and an allowlist of functions; everything else is denied;
  4. ATTACH is disabled (attached-database limit 0), trusted_schema is OFF so a crafted target
     file cannot run functions from views/triggers, and extension loading stays disabled;
  5. a progress handler enforces the time limit and results are capped by rows and bytes.
SQLite has no users or grants: anyone who can access the file through the OS can modify it.
"""

import re
import sqlite3
import time
from collections.abc import Callable
from pathlib import Path

from app.targets.base import (
    QueryLimits,
    ReadOnlyResult,
    TargetQueryFailed,
    TargetQueryRejected,
    TargetQueryTimeout,
    TargetUnavailable,
    TruncationReason,
)
from app.targets.sql_policy import MAX_SQL_LENGTH, validate_read_only_sql

DATABASE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.(?:db|sqlite|sqlite3)")
PROGRESS_STEPS = 1000
ALLOWED_FUNCTIONS = frozenset(
    {
        # aggregates and window functions
        "avg",
        "count",
        "group_concat",
        "max",
        "min",
        "string_agg",
        "sum",
        "total",
        "row_number",
        "rank",
        "dense_rank",
        "percent_rank",
        "cume_dist",
        "ntile",
        "lag",
        "lead",
        "first_value",
        "last_value",
        "nth_value",
        # scalar
        "abs",
        "coalesce",
        "ifnull",
        "iif",
        "nullif",
        "length",
        "lower",
        "upper",
        "trim",
        "ltrim",
        "rtrim",
        "substr",
        "substring",
        "replace",
        "instr",
        "round",
        "sign",
        "char",
        "unicode",
        "printf",
        "format",
        "quote",
        "typeof",
        "like",
        "glob",
        "likely",
        "unlikely",
        "concat",
        "concat_ws",
        "octet_length",
        # date and time
        "date",
        "time",
        "datetime",
        "julianday",
        "strftime",
        "unixepoch",
        "timediff",
        # math (when compiled in)
        "ceil",
        "ceiling",
        "floor",
        "trunc",
        "mod",
        "pow",
        "power",
        "sqrt",
        "exp",
        "ln",
        "log",
        "log10",
        "log2",
        "pi",
    }
)
_ALLOWED_ACTIONS = frozenset(
    {
        sqlite3.SQLITE_SELECT,
        sqlite3.SQLITE_READ,
        sqlite3.SQLITE_FUNCTION,
        sqlite3.SQLITE_RECURSIVE,
    }
)


def _authorizer(
    action: int, arg1: str | None, arg2: str | None, database: str | None, source: str | None
) -> int:
    if action not in _ALLOWED_ACTIONS:
        return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_READ:
        table = (arg1 or "").lower()
        if database not in (None, "main") or table.startswith(("sqlite_", "pragma_")):
            return sqlite3.SQLITE_DENY
    if action == sqlite3.SQLITE_FUNCTION and (arg2 or "").lower() not in ALLOWED_FUNCTIONS:
        return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK


def _value_size(value: object) -> int:
    if value is None:
        return 1
    if isinstance(value, bytes):
        return len(value)
    if isinstance(value, str):
        return len(value.encode("utf-8"))
    return 8


class SQLiteTargetAdapter:
    dialect = "sqlite"

    def __init__(self, *, root: Path, database_name: str, busy_timeout_ms: int = 5000) -> None:
        self._path = self._resolve(root, database_name)
        self._busy_timeout_ms = busy_timeout_ms

    @staticmethod
    def _resolve(root: Path, database_name: str) -> Path:
        # Workspace configuration may only name a file inside the configured target root.
        if not DATABASE_NAME.fullmatch(database_name):
            raise TargetUnavailable("invalid_database_name")
        base = root.expanduser().resolve()
        path = (base / database_name).resolve()
        if path.parent != base:
            raise TargetUnavailable("outside_target_root")
        return path

    def _connect(self) -> sqlite3.Connection:
        if not self._path.is_file():
            raise TargetUnavailable("missing")
        try:
            connection = sqlite3.connect(
                f"{self._path.as_uri()}?mode=ro",
                uri=True,
                isolation_level=None,
                timeout=self._busy_timeout_ms / 1000,
                check_same_thread=False,
            )
        except sqlite3.Error:
            raise TargetUnavailable("open_failed") from None
        try:
            connection.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
            connection.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH, MAX_SQL_LENGTH)
            connection.execute("PRAGMA query_only = ON")
            connection.execute("PRAGMA trusted_schema = OFF")
            if connection.execute("PRAGMA query_only").fetchone() != (1,):
                raise TargetUnavailable("read_only_unavailable")
            connection.set_authorizer(_authorizer)
        except sqlite3.Error:
            connection.close()
            raise TargetUnavailable("configuration_failed") from None
        except BaseException:
            connection.close()
            raise
        return connection

    def check_connection(self) -> None:
        self.execute_read_only("SELECT 1", QueryLimits(max_rows=1, timeout_ms=5000))

    def execute_read_only(self, sql: str, limits: QueryLimits) -> ReadOnlyResult:
        statement = validate_read_only_sql(sql)
        connection = self._connect()
        started = time.monotonic()
        deadline = started + limits.timeout_ms / 1000
        timed_out = False

        def progress() -> int:
            nonlocal timed_out
            timed_out = time.monotonic() >= deadline
            return 1 if timed_out else 0

        connection.set_progress_handler(progress, PROGRESS_STEPS)
        try:
            cursor = connection.execute(statement)
            columns = tuple(column[0] for column in cursor.description or ())
            rows, reason = self._collect(cursor.fetchmany, limits)
        except sqlite3.ProgrammingError:
            raise TargetQueryRejected("multiple_statements") from None
        except sqlite3.DatabaseError as error:
            if timed_out:
                raise TargetQueryTimeout() from None
            if "not authorized" in str(error) or "prohibited" in str(error):
                raise TargetQueryRejected("operation_not_permitted") from None
            if getattr(error, "sqlite_errorname", "").startswith(("SQLITE_BUSY", "SQLITE_LOCKED")):
                raise TargetUnavailable("busy") from None
            raise TargetQueryFailed() from None
        finally:
            connection.close()
        return ReadOnlyResult(
            columns=columns,
            rows=rows,
            truncated=reason is not None,
            truncation_reason=reason,
            duration_ms=int((time.monotonic() - started) * 1000),
        )

    @staticmethod
    def _collect(
        fetch: Callable[[int], list[tuple[object, ...]]], limits: QueryLimits
    ) -> tuple[tuple[tuple[object, ...], ...], TruncationReason | None]:
        rows: list[tuple[object, ...]] = []
        size = 0
        while batch := fetch(min(500, limits.max_rows + 1)):
            for row in batch:
                row_size = sum(_value_size(value) for value in row)
                over_rows = len(rows) >= limits.max_rows
                over_bytes = size + row_size > limits.max_bytes
                if over_rows or over_bytes:
                    if over_rows and over_bytes:
                        return tuple(rows), "both"
                    return tuple(rows), "row_limit" if over_rows else "byte_limit"
                rows.append(tuple(row))
                size += row_size
        return tuple(rows), None
