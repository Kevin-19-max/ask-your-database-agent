"""Ordered, checked-in SQLite migrations tracked with PRAGMA user_version.

Only for the local SQLite provider. PostgreSQL is provisioned by database/scripts 08/09.
Migrations are applied explicitly by an operator, never during application startup.
"""

import re
import sqlite3
from dataclasses import dataclass
from importlib import resources
from pathlib import Path

from app.database.sqlite import open_connection

SQLITE_TRIGGERS = frozenset(
    {
        "workspace_owner_membership",
        "workspace_owner_immutable",
        "membership_owner_update_guard",
        "membership_owner_delete_guard",
        "membership_identity_guard",
        "membership_owner_insert_guard",
        "membership_owner_match_guard",
        "connection_workspace_guard",
        "connection_version",
        "request_guard",
        "confirmation_consumed_guard",
        "confirmation_binding_guard",
        "confirmation_confirm_guard",
    }
)


class SQLiteMigrationError(Exception):
    """Raised without driver text or filesystem paths."""


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    sql: str


def load_migrations() -> tuple[Migration, ...]:
    migrations = []
    for entry in resources.files(__package__).iterdir():
        match = re.fullmatch(r"(\d{4})_(\w+)\.sql", entry.name)
        if match:
            migrations.append(
                Migration(int(match.group(1)), match.group(2), entry.read_text(encoding="utf-8"))
            )
    migrations.sort(key=lambda migration: migration.version)
    if [m.version for m in migrations] != list(range(1, len(migrations) + 1)):
        raise SQLiteMigrationError("SQLite migrations must be numbered consecutively from 0001.")
    return tuple(migrations)


LATEST_SCHEMA_VERSION = len(load_migrations())


def current_version(connection: sqlite3.Connection) -> int:
    return int(connection.execute("PRAGMA user_version").fetchone()[0])


def upgrade(path: Path, *, busy_timeout_ms: int = 5000) -> int:
    """Apply pending migrations, each in its own IMMEDIATE transaction. Returns the version."""
    path = path.resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        connection = open_connection(path, "rwc", busy_timeout_ms=busy_timeout_ms)
    except sqlite3.Error:
        raise SQLiteMigrationError("The SQLite database could not be opened.") from None
    try:
        version = current_version(connection)
        migrations = load_migrations()
        if version > len(migrations):
            raise SQLiteMigrationError("The database schema is newer than this backend.")
        for migration in migrations[version:]:
            try:
                connection.executescript(
                    f"BEGIN IMMEDIATE;\n{migration.sql}\n"
                    f"PRAGMA user_version = {migration.version};\nCOMMIT;"
                )
            except sqlite3.Error:
                if connection.in_transaction:
                    connection.execute("ROLLBACK")
                raise SQLiteMigrationError(
                    f"SQLite migration {migration.version:04d} failed and was rolled back."
                ) from None
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise SQLiteMigrationError("Foreign-key check failed after migration.")
        return current_version(connection)
    finally:
        connection.close()


def status(path: Path, *, busy_timeout_ms: int = 5000) -> int:
    path = path.resolve()
    if not path.is_file():
        return 0
    try:
        connection = open_connection(path, "ro", busy_timeout_ms=busy_timeout_ms)
    except sqlite3.Error:
        raise SQLiteMigrationError("The SQLite database could not be opened.") from None
    try:
        return current_version(connection)
    finally:
        connection.close()
