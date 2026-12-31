import logging
import os

import pytest

from app.database.session import ApplicationDatabase
from app.database.sqlite_migrations import upgrade
from app.settings import ApplicationDatabaseSettings


@pytest.fixture(autouse=True)
def isolate_application_environment(monkeypatch):
    loggers = [logging.getLogger(name) for name in (
        "ayda.database", "sqlalchemy.engine", "sqlalchemy.pool"
    )]
    previous = [(logger, logger.handlers[:], logger.level, logger.propagate) for logger in loggers]
    for key in list(os.environ):
        if key.startswith(("AYDA_", "AZURE_OPENAI_")):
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


@pytest.fixture
def sqlite_settings(tmp_path):
    """Settings for a fresh, migrated SQLite database in pytest's temporary directory."""
    path = tmp_path / "data" / "application.db"
    upgrade(path)
    return ApplicationDatabaseSettings(
        provider="sqlite", sqlite_path=path, sqlite_busy_timeout_ms=200
    )


@pytest.fixture
def sqlite_database(sqlite_settings):
    database = ApplicationDatabase(sqlite_settings)
    try:
        yield database
    finally:
        database.dispose()


def pytest_addoption(parser):
    parser.addoption(
        "--live-azure", action="store_true", default=False,
        help="Explicitly send the synthetic text-to-SQL evaluation to Azure (billable).",
    )
