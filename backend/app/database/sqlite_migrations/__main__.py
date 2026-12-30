import argparse
import sys

from pydantic import ValidationError

from app.database.sqlite_migrations import (
    LATEST_SCHEMA_VERSION,
    SQLiteMigrationError,
    status,
    upgrade,
)
from app.settings import ApplicationDatabaseSettings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.database.sqlite_migrations",
        description="Apply or inspect SQLite application-database migrations "
        "(AYDA_APP_DB_PROVIDER=sqlite).",
    )
    parser.add_argument("command", choices=("upgrade", "status"))
    arguments = parser.parse_args(argv)
    try:
        settings = ApplicationDatabaseSettings()
    except ValidationError:
        print("Application database configuration is invalid.", file=sys.stderr)
        return 2
    if settings.provider != "sqlite":
        print("Set AYDA_APP_DB_PROVIDER=sqlite to manage SQLite migrations.", file=sys.stderr)
        return 2
    try:
        if arguments.command == "upgrade":
            version = upgrade(
                settings.sqlite_file(), busy_timeout_ms=settings.sqlite_busy_timeout_ms
            )
        else:
            version = status(
                settings.sqlite_file(), busy_timeout_ms=settings.sqlite_busy_timeout_ms
            )
    except SQLiteMigrationError as error:
        print(str(error), file=sys.stderr)
        return 1
    print(f"SQLite schema version {version} (latest {LATEST_SCHEMA_VERSION}).")
    return 0 if arguments.command == "status" or version == LATEST_SCHEMA_VERSION else 1


if __name__ == "__main__":
    raise SystemExit(main())
