from sqlalchemy.exc import (
    DBAPIError,
    IntegrityError,
    OperationalError,
    SQLAlchemyError,
    TimeoutError,
)


class ApplicationDatabaseError(Exception):
    code = "application_database_error"

    def __init__(self) -> None:
        super().__init__("Application database operation could not be completed.")


class ApplicationDatabaseUnavailable(ApplicationDatabaseError):
    code = "application_database_unavailable"


class ApplicationDatabaseBusy(ApplicationDatabaseUnavailable):
    code = "application_database_busy"


class ApplicationDatabaseConflict(ApplicationDatabaseError):
    code = "application_database_conflict"


class ApplicationDatabaseConfigurationError(ApplicationDatabaseError):
    code = "application_database_configuration_error"


SQLITE_BUSY = frozenset({"SQLITE_BUSY", "SQLITE_LOCKED"})
SQLITE_CONFIGURATION = frozenset({
    "SQLITE_CANTOPEN", "SQLITE_NOTADB", "SQLITE_CORRUPT", "SQLITE_READONLY", "SQLITE_PERM",
    "SQLITE_AUTH",
})


def translate_database_error(error: SQLAlchemyError) -> ApplicationDatabaseError:
    if isinstance(error, IntegrityError):
        return ApplicationDatabaseConflict()
    if isinstance(error, DBAPIError):
        sqlstate = getattr(error.orig, "sqlstate", None) or ""
        if sqlstate.startswith("28") or sqlstate == "3D000":
            return ApplicationDatabaseConfigurationError()
        # Extended codes such as SQLITE_BUSY_SNAPSHOT are grouped by their primary code.
        sqlite_code = "_".join((getattr(error.orig, "sqlite_errorname", None) or "").split("_")[:2])
        if sqlite_code in SQLITE_BUSY:
            return ApplicationDatabaseBusy()
        if sqlite_code in SQLITE_CONFIGURATION:
            return ApplicationDatabaseConfigurationError()
    if isinstance(error, (OperationalError, TimeoutError)) or (
        isinstance(error, DBAPIError) and error.connection_invalidated
    ):
        return ApplicationDatabaseUnavailable()
    return ApplicationDatabaseError()
