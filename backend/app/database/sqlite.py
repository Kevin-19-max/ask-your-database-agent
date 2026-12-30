"""SQLite provider for the application database (local development and tests only).

SQLite has no server, roles, grants, statement timeout or schema namespaces. This module
configures each connection so the existing models and constraints behave as closely to the
PostgreSQL deployment as SQLite allows; see the root README for the remaining differences.
"""

import sqlite3
from pathlib import Path
from typing import Any, Literal

from sqlalchemy import event
from sqlalchemy.engine import Engine
from sqlalchemy.pool import QueuePool

SQLITE_MINIMUM_VERSION = (3, 35, 0)
OpenMode = Literal["ro", "rw", "rwc"]


def _btrim(value: str | None) -> str | None:
    # PostgreSQL btrim(text) removes spaces only, unlike Python's default strip().
    return None if value is None else value.strip(" ")


def _octet_length(value: object) -> int | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        return len(value)
    return len(str(value).encode("utf-8"))


def register_functions(connection: sqlite3.Connection) -> None:
    """Register PostgreSQL-compatible functions used by CHECK constraints."""
    connection.create_function("btrim", 1, _btrim, deterministic=True)
    if sqlite3.sqlite_version_info < (3, 43, 0):
        connection.create_function("octet_length", 1, _octet_length, deterministic=True)


def database_uri(path: Path, mode: OpenMode) -> str:
    return f"{path.resolve().as_uri()}?mode={mode}"


def open_connection(path: Path, mode: OpenMode, *, busy_timeout_ms: int) -> sqlite3.Connection:
    if sqlite3.sqlite_version_info < SQLITE_MINIMUM_VERSION:
        raise sqlite3.NotSupportedError("SQLite library is too old")
    connection = sqlite3.connect(
        database_uri(path, mode),
        uri=True,
        timeout=busy_timeout_ms / 1000,
        isolation_level=None,
        check_same_thread=False,
    )
    try:
        configure_connection(connection, busy_timeout_ms=busy_timeout_ms, writable=mode != "ro")
    except BaseException:
        connection.close()
        raise
    return connection


def configure_connection(
    connection: sqlite3.Connection, *, busy_timeout_ms: int, writable: bool
) -> None:
    register_functions(connection)
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute(f"PRAGMA busy_timeout = {int(busy_timeout_ms)}")
    connection.execute("PRAGMA case_sensitive_like = ON")
    connection.execute("PRAGMA recursive_triggers = OFF")
    if writable:
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA synchronous = FULL")
    if connection.execute("PRAGMA foreign_keys").fetchone() != (1,):
        raise sqlite3.NotSupportedError("SQLite foreign-key enforcement is unavailable")


def engine_arguments(settings: Any) -> dict[str, Any]:
    path: Path = settings.sqlite_file()
    timeout = settings.sqlite_busy_timeout_ms

    def creator() -> sqlite3.Connection:
        return open_connection(path, "rw", busy_timeout_ms=timeout)

    return {
        "creator": creator,
        "poolclass": QueuePool,
        "pool_size": settings.pool_size,
        "max_overflow": settings.max_overflow,
        "pool_timeout": settings.pool_timeout,
        "pool_recycle": settings.pool_recycle,
        "pool_pre_ping": True,
        "pool_use_lifo": True,
        "pool_reset_on_return": "rollback",
        "echo": False,
        "echo_pool": False,
        "hide_parameters": True,
        "execution_options": {"schema_translate_map": {"application": None}},
    }


def install_engine_events(engine: Engine) -> None:
    # pysqlite's legacy transaction handling is disabled (isolation_level=None) and every
    # SQLAlchemy transaction starts with BEGIN IMMEDIATE, taking the write lock up front so a
    # concurrent writer waits for busy_timeout instead of failing on lock upgrade.
    @event.listens_for(engine, "begin")
    def begin_immediate(connection) -> None:
        connection.exec_driver_sql("BEGIN IMMEDIATE")
