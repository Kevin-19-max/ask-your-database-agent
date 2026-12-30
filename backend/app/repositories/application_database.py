from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models import Base


class ApplicationDatabaseRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def is_ready(self) -> bool:
        if self.session.get_bind().dialect.name == "sqlite":
            return self._sqlite_is_ready()
        checks = [func.current_database() == "ask_your_database_agent"]
        checks.extend(
            func.to_regclass(table.fullname).is_not(None)
            for table in Base.metadata.sorted_tables
        )
        return all(self.session.execute(select(*checks)).one())

    def _sqlite_is_ready(self) -> bool:
        # Verifies the connection safeguards the schema depends on, the migration version and
        # the presence of every mapped table and trigger. Application rows are never read.
        from app.database.sqlite_migrations import LATEST_SCHEMA_VERSION, SQLITE_TRIGGERS

        def pragma(name: str) -> int:
            return int(self.session.execute(text(f"PRAGMA {name}")).scalar_one())

        if pragma("foreign_keys") != 1 or pragma("recursive_triggers") != 0:
            return False
        if pragma("user_version") != LATEST_SCHEMA_VERSION:
            return False
        objects = set(self.session.execute(text(
            "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger')"
        )).tuples())
        tables = {("table", table.name) for table in Base.metadata.sorted_tables}
        triggers = {("trigger", name) for name in SQLITE_TRIGGERS}
        return tables <= objects and triggers <= objects
