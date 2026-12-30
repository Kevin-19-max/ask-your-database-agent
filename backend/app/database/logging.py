import json
import logging
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Literal, get_args
from uuid import UUID

from app.database.errors import (
    ApplicationDatabaseBusy,
    ApplicationDatabaseConfigurationError,
    ApplicationDatabaseConflict,
    ApplicationDatabaseError,
    ApplicationDatabaseUnavailable,
)

DatabaseEvent = Literal[
    "ready", "stopped", "operation_failed", "startup_failed", "configuration_invalid"
]
EVENT_NAMES = frozenset(get_args(DatabaseEvent))
ERROR_CODES = frozenset({
    ApplicationDatabaseError.code,
    ApplicationDatabaseUnavailable.code,
    ApplicationDatabaseBusy.code,
    ApplicationDatabaseConflict.code,
    ApplicationDatabaseConfigurationError.code,
    "invalid_configuration",
})

correlation_id: ContextVar[UUID | None] = ContextVar("correlation_id", default=None)
logger = logging.getLogger("ayda.database")


class DatabaseLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        event = record.msg if isinstance(record.msg, str) and record.msg in EVENT_NAMES else "unrecognized_event"
        identifier = getattr(record, "correlation_id", None)
        error_code = getattr(record, "error_code", None)
        if error_code is not None and not (isinstance(error_code, str) and error_code in ERROR_CODES):
            error_code = ApplicationDatabaseError.code
        return json.dumps({
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
            "level": record.levelname,
            "component": "application_database",
            "event": event,
            "correlation_id": str(identifier) if isinstance(identifier, UUID) else None,
            "error_code": error_code,
        })


def configure_database_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(DatabaseLogFormatter())
    logger.handlers = [handler]
    logger.setLevel(logging.INFO)
    logger.propagate = False
    for name in ("sqlalchemy.engine", "sqlalchemy.pool"):
        sql_logger = logging.getLogger(name)
        sql_logger.handlers = [logging.NullHandler()]
        sql_logger.setLevel(logging.CRITICAL + 1)
        sql_logger.propagate = False


def log_database_event(
    event: DatabaseEvent,
    *,
    error_code: str | None = None,
) -> None:
    logger.log(
        logging.ERROR if error_code else logging.INFO,
        event,
        extra={"correlation_id": correlation_id.get(), "error_code": error_code},
    )
