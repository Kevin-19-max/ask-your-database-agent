from unittest.mock import MagicMock

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.dependencies import get_application_session
from app.database.errors import (
    ApplicationDatabaseConfigurationError,
    ApplicationDatabaseConflict,
    ApplicationDatabaseError,
    ApplicationDatabaseUnavailable,
)
from app.database.logging import correlation_id
from app.main import create_app


def test_startup_checks_readiness_and_shutdown_disposes(monkeypatch, settings):
    from app.models import Base

    monkeypatch.setattr(Base.metadata, "create_all", MagicMock(side_effect=AssertionError("DDL forbidden")))
    monkeypatch.setattr(Base.metadata, "drop_all", MagicMock(side_effect=AssertionError("DDL forbidden")))
    database = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    service = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabaseService", service)
    application = create_app(settings)
    with TestClient(application) as client:
        assert application.state.application_database is database
        response = client.get("/health/live")
        assert response.json() == {"status": "alive"}
        assert response.headers["X-Correlation-ID"]
        assert client.get("/health/ready").json() == {"status": "ready"}
        assert service.return_value.check_readiness.call_count == 2
    database.dispose.assert_called_once()
    assert application.state.application_database is None
    assert correlation_id.get() is None


def test_failed_startup_disposes_and_exposes_only_safe_message(monkeypatch, settings):
    database = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    service = MagicMock()
    service.return_value.check_readiness.side_effect = ApplicationDatabaseUnavailable()
    monkeypatch.setattr("app.main.ApplicationDatabaseService", service)
    with pytest.raises(RuntimeError, match="Application database is not ready"):
        with TestClient(create_app(settings)):
            pytest.fail("Startup must fail")
    database.dispose.assert_called_once()


def test_missing_configuration_fails_without_connecting_or_printing_settings(monkeypatch):
    constructor = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabase", constructor)
    with pytest.raises(RuntimeError, match="configuration is invalid"):
        with TestClient(create_app()):
            pytest.fail("Configuration must be required")
    constructor.assert_not_called()


def test_engine_creation_failure_is_sanitized(monkeypatch, settings):
    from sqlalchemy.exc import ArgumentError

    monkeypatch.setattr(
        "app.main.ApplicationDatabase", MagicMock(side_effect=ArgumentError("SECRET_DSN"))
    )
    with pytest.raises(RuntimeError, match="Application database is not ready") as caught:
        with TestClient(create_app(settings)):
            pytest.fail("Engine creation must fail safely")
    assert "SECRET_DSN" not in str(caught.value)
    assert caught.value.__suppress_context__


def test_shutdown_failure_resets_state_and_context(monkeypatch, settings):
    database = MagicMock()
    database.dispose.side_effect = ApplicationDatabaseUnavailable()
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    monkeypatch.setattr("app.main.ApplicationDatabaseService", MagicMock())
    application = create_app(settings)
    with pytest.raises(RuntimeError, match="Application database shutdown failed"):
        with TestClient(application):
            pass
    assert application.state.application_database is None
    assert correlation_id.get() is None


@pytest.mark.anyio
async def test_cancelled_lifespan_still_disposes_database(monkeypatch, settings):
    import anyio

    database = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    monkeypatch.setattr("app.main.ApplicationDatabaseService", MagicMock())
    application = create_app(settings)
    with anyio.CancelScope() as scope:
        async with application.router.lifespan_context(application):
            scope.cancel()
            await anyio.sleep(0)
    database.dispose.assert_called_once()
    assert application.state.application_database is None
    assert correlation_id.get() is None


@pytest.mark.parametrize("error_type", [
    ApplicationDatabaseUnavailable, ApplicationDatabaseError,
    ApplicationDatabaseConfigurationError, ApplicationDatabaseConflict,
])
def test_database_failure_response_is_safe_and_correlated(monkeypatch, settings, error_type):
    database = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    service = MagicMock()
    monkeypatch.setattr("app.main.ApplicationDatabaseService", service)
    with TestClient(create_app(settings)) as client:
        service.return_value.check_readiness.side_effect = error_type()
        response = client.get("/health/ready")
        assert response.status_code == 503
        error = response.json()["error"]
        assert error["correlation_id"] == response.headers["X-Correlation-ID"]
        assert error["code"] == error_type.code
        assert settings.host not in response.text
        assert settings.password.get_secret_value() not in response.text


def test_session_dependency_commits_before_response_and_translates_commit_failure(monkeypatch, settings):
    from app.database.session import ApplicationDatabase

    database = ApplicationDatabase(settings)
    factory = MagicMock()
    session = factory.return_value.__enter__.return_value
    session.begin.return_value.__exit__.side_effect = IntegrityError(
        "SECRET_SQL", {}, Exception("SECRET_VALUE")
    )
    monkeypatch.setattr(database, "session_factory", factory)
    monkeypatch.setattr("app.main.ApplicationDatabase", MagicMock(return_value=database))
    monkeypatch.setattr("app.main.ApplicationDatabaseService", MagicMock())
    application = create_app(settings)

    @application.get("/unit-session")
    def unit_session(session: Session = Depends(get_application_session, scope="function")):
        return {"status": "not_committed_yet"}

    with TestClient(application) as client:
        response = client.get("/unit-session")
        assert response.status_code == 409
        assert "not_committed_yet" not in response.text
        assert "SECRET" not in response.text
        factory.return_value.__exit__.assert_called_once()
