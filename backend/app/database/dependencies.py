from collections.abc import Iterator

from fastapi import Request
from sqlalchemy.orm import Session

from app.database.session import ApplicationDatabase


def get_application_session(request: Request) -> Iterator[Session]:
    database: ApplicationDatabase = request.app.state.application_database
    with database.session() as session:
        yield session
