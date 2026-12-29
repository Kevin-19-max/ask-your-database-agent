import logging
import os

import pytest

from app.settings import ApplicationDatabaseSettings


@pytest.fixture(autouse=True)
def isolate_application_environment(monkeypatch):
    loggers = [logging.getLogger(name) for name in (
        "ayda.database", "sqlalchemy.engine", "sqlalchemy.pool"
    )]
    previous = [(logger, logger.handlers[:], logger.level, logger.propagate) for logger in loggers]
    for key in list(os.environ):
        if key.startswith("AYDA_APP_DB_"):
            monkeypatch.delenv(key)
    try:
        yield
    finally:
        for logger, handlers, level, propagate in previous:
            logger.handlers = handlers
            logger.setLevel(level)
            logger.propagate = propagate


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def settings():
    return ApplicationDatabaseSettings(
        host="db.example.invalid", user="test_service", password="unit-test-only", sslmode="disable"
    )
