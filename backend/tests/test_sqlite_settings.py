import sqlite3
from pathlib import Path

import pytest
from pydantic import ValidationError
from sqlalchemy.exc import OperationalError

from app.database.errors import (
    ApplicationDatabaseBusy,
    ApplicationDatabaseConfigurationError,
    translate_database_error,
)
from app.settings import ApplicationDatabaseSettings


def test_sqlite_provider_needs_no_postgresql_credentials(monkeypatch):
    monkeypatch.setenv("AYDA_APP_DB_PROVIDER", "sqlite")
    monkeypatch.setenv("AYDA_APP_DB_SQLITE_PATH", "data/dev.db")
    monkeypatch.setenv("DATABASE_URL", "postgresql://ignored.invalid/db")
    settings = ApplicationDatabaseSettings()
    assert settings.provider == "sqlite"
    assert settings.sqlite_path == Path("data/dev.db")
    assert settings.sqlite_file().is_absolute()
    assert settings.connection_url().drivername == "sqlite+pysqlite"
    assert settings.connection_url().database is None


def test_default_provider_remains_postgresql_and_requires_credentials():
    with pytest.raises(ValidationError):
        ApplicationDatabaseSettings()
    with pytest.raises(ValidationError):
        ApplicationDatabaseSettings(host="db.invalid", user="service")


@pytest.mark.parametrize("path", ["", " ", ":memory:", "file:x.db?mode=rwc", "data/\nx.db"])
def test_sqlite_path_rejects_memory_uri_and_control_characters(path):
    with pytest.raises(ValidationError) as caught:
        ApplicationDatabaseSettings(provider="sqlite", sqlite_path=path)
    assert "input_value=" not in str(caught.value)


def test_unknown_provider_is_rejected():
    with pytest.raises(ValidationError):
        ApplicationDatabaseSettings(provider="mysql")


def sqlite_error(name: str) -> OperationalError:
    original = sqlite3.OperationalError("SECRET C:/private/path.db")
    original.sqlite_errorname = name
    return OperationalError("SECRET_SQL", {}, original)


@pytest.mark.parametrize(
    "name, expected",
    [
        ("SQLITE_BUSY", ApplicationDatabaseBusy),
        ("SQLITE_BUSY_SNAPSHOT", ApplicationDatabaseBusy),
        ("SQLITE_LOCKED", ApplicationDatabaseBusy),
        ("SQLITE_CANTOPEN", ApplicationDatabaseConfigurationError),
        ("SQLITE_NOTADB", ApplicationDatabaseConfigurationError),
        ("SQLITE_READONLY_DBMOVED", ApplicationDatabaseConfigurationError),
    ],
)
def test_sqlite_errors_map_to_safe_categories(name, expected):
    result = translate_database_error(sqlite_error(name))
    assert type(result) is expected
    assert "SECRET" not in str(result) and "private" not in repr(result)
