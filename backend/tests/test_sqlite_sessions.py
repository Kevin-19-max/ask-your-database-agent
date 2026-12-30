import sqlite3
import time
from uuid import uuid4

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select, text
from sqlalchemy.orm import Session

from app.database.dependencies import get_application_session
from app.database.errors import (
    ApplicationDatabaseBusy,
    ApplicationDatabaseConfigurationError,
    ApplicationDatabaseConflict,
    ApplicationDatabaseUnavailable,
)
from app.database.session import ApplicationDatabase
from app.database.sqlite import open_connection
from app.main import create_app
from app.models import AuditEvent, User
from app.repositories.audit import AuditEventRepository
from app.services.application_database import ApplicationDatabaseService
from app.settings import ApplicationDatabaseSettings

HASH = "$2b$12$unit-test-only-bcrypt-shaped-value"


def count_users(database):
    with database.session() as session:
        return session.execute(select(func.count()).select_from(User)).scalar_one()


def test_engine_is_sqlite_with_pooled_connections_and_safety_pragmas(sqlite_database):
    assert sqlite_database.engine.dialect.name == "sqlite"
    assert sqlite_database.engine.hide_parameters
    with sqlite_database.session() as session:
        pragmas = {
            name: session.execute(text(f"PRAGMA {name}")).scalar_one()
            for name in ("foreign_keys", "recursive_triggers", "journal_mode")
        }
        assert session.connection().connection.dbapi_connection.in_transaction
    assert pragmas == {"foreign_keys": 1, "recursive_triggers": 0, "journal_mode": "wal"}
    assert sqlite_database.engine.pool.checkedout() == 0


def test_successful_session_commits(sqlite_database):
    with sqlite_database.session() as session:
        session.add(User(sign_in_identifier="a@example.test", password_hash=HASH))
    assert count_users(sqlite_database) == 1


def test_exception_rolls_back_whole_transaction(sqlite_database):
    with pytest.raises(RuntimeError):
        with sqlite_database.session() as session:
            session.add(User(sign_in_identifier="a@example.test", password_hash=HASH))
            session.flush()
            raise RuntimeError("operation failed")
    assert count_users(sqlite_database) == 0


def test_constraint_failure_rolls_back_earlier_writes_and_is_sanitized(sqlite_database, caplog):
    with pytest.raises(ApplicationDatabaseConflict) as caught:
        with sqlite_database.session() as session:
            session.add(User(sign_in_identifier="a@example.test", password_hash=HASH))
            session.flush()
            session.add(User(sign_in_identifier="A@EXAMPLE.TEST", password_hash=HASH))
            session.flush()
    assert "example.test" not in str(caught.value)
    assert caught.value.__suppress_context__
    assert count_users(sqlite_database) == 0
    assert sqlite_database.engine.pool.checkedout() == 0


def test_audit_insert_works_without_returning(sqlite_database):
    identifier = uuid4()
    with sqlite_database.session() as session:
        AuditEventRepository(session).append(event_type="sqlite_smoke", correlation_id=identifier)
    with sqlite_database.session() as session:
        stored = session.execute(select(AuditEvent.correlation_id)).scalar_one()
    assert stored == identifier


def test_readiness_passes_for_migrated_database(sqlite_database):
    ApplicationDatabaseService(sqlite_database).check_readiness()


def test_readiness_fails_closed_on_schema_version_or_missing_trigger(sqlite_settings):
    connection = open_connection(sqlite_settings.sqlite_file(), "rw", busy_timeout_ms=200)
    connection.execute("DROP TRIGGER request_guard")
    connection.close()
    database = ApplicationDatabase(sqlite_settings)
    try:
        with pytest.raises(ApplicationDatabaseConfigurationError):
            ApplicationDatabaseService(database).check_readiness()
    finally:
        database.dispose()


def test_unmigrated_database_file_is_never_created_by_the_application(tmp_path):
    path = tmp_path / "data" / "missing.db"
    database = ApplicationDatabase(ApplicationDatabaseSettings(provider="sqlite", sqlite_path=path))
    try:
        with pytest.raises(ApplicationDatabaseConfigurationError):
            ApplicationDatabaseService(database).check_readiness()
    finally:
        database.dispose()
    assert not path.exists()


def test_concurrent_writer_gets_busy_error_after_timeout(sqlite_settings, sqlite_database):
    blocker = sqlite3.connect(sqlite_settings.sqlite_file(), isolation_level=None)
    blocker.execute("BEGIN IMMEDIATE")
    started = time.monotonic()
    try:
        with pytest.raises(ApplicationDatabaseBusy) as caught:
            with sqlite_database.session() as session:
                session.add(User(sign_in_identifier="a@example.test", password_hash=HASH))
    finally:
        blocker.execute("ROLLBACK")
        blocker.close()
    assert time.monotonic() - started >= 0.15
    assert isinstance(caught.value, ApplicationDatabaseUnavailable)
    assert count_users(sqlite_database) == 0


def test_fastapi_starts_reports_ready_and_disposes_with_sqlite(sqlite_settings):
    application = create_app(sqlite_settings)
    with TestClient(application) as client:
        response = client.get("/health/ready")
        assert response.status_code == 200 and response.json() == {"status": "ready"}
        assert response.headers["X-Correlation-ID"]
        database = application.state.application_database
    assert application.state.application_database is None
    with pytest.raises(ApplicationDatabaseUnavailable):
        with database.session():
            pytest.fail("Disposed database must not reopen")


def test_startup_fails_safely_for_unmigrated_sqlite_database(tmp_path):
    path = tmp_path / "private-folder" / "app.db"
    settings = ApplicationDatabaseSettings(provider="sqlite", sqlite_path=path)
    with pytest.raises(RuntimeError, match="Application database is not ready") as caught:
        with TestClient(create_app(settings)):
            pytest.fail("Startup must fail")
    assert "private-folder" not in str(caught.value)


def test_function_scoped_dependency_commits_before_response(sqlite_settings):
    application = create_app(sqlite_settings)

    @application.post("/unit-users")
    def create_user(session: Session = Depends(get_application_session, scope="function")):
        session.execute(
            insert(User).values(sign_in_identifier="d@example.test", password_hash=HASH)
        )
        return {"status": "created"}

    @application.post("/unit-conflict")
    def conflict(session: Session = Depends(get_application_session, scope="function")):
        session.execute(
            insert(User).values(sign_in_identifier="d@example.test", password_hash=HASH)
        )
        return {"status": "should_not_be_sent"}

    with TestClient(application) as client:
        assert client.post("/unit-users").json() == {"status": "created"}
        response = client.post("/unit-conflict")
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "application_database_conflict"
        assert "should_not_be_sent" not in response.text
        assert str(sqlite_settings.sqlite_file()) not in response.text
        assert count_users(application.state.application_database) == 1
