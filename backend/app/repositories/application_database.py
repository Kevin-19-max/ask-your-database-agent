from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Base


class ApplicationDatabaseRepository:
    def __init__(self, session: Session) -> None:
        self.session = session

    def is_ready(self) -> bool:
        checks = [func.current_database() == "ask_your_database_agent"]
        checks.extend(
            func.to_regclass(table.fullname).is_not(None)
            for table in Base.metadata.sorted_tables
        )
        return all(self.session.execute(select(*checks)).one())
