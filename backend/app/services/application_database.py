from app.database.errors import ApplicationDatabaseConfigurationError
from app.database.session import ApplicationDatabase
from app.repositories.application_database import ApplicationDatabaseRepository


class ApplicationDatabaseService:
    def __init__(self, database: ApplicationDatabase) -> None:
        self.database = database

    def check_readiness(self) -> None:
        with self.database.session() as session:
            if not ApplicationDatabaseRepository(session).is_ready():
                raise ApplicationDatabaseConfigurationError()
