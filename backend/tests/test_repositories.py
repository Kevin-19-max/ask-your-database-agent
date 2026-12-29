from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from sqlalchemy.dialects import postgresql

from app.database.errors import ApplicationDatabaseConfigurationError
from app.repositories.application_database import ApplicationDatabaseRepository
from app.repositories.audit import AuditEventRepository
from app.services.application_database import ApplicationDatabaseService


def test_readiness_checks_all_application_tables_without_reading_sensitive_columns():
    session = MagicMock()
    session.execute.return_value.one.return_value = (True,) * 11
    assert ApplicationDatabaseRepository(session).is_ready()
    statement = session.execute.call_args.args[0]
    compiled = statement.compile(dialect=postgresql.dialect())
    assert "password" not in str(compiled)
    assert "current_database()" in str(compiled)
    assert set(compiled.params.values()) == {
        "ask_your_database_agent", "application.users", "application.workspaces",
        "application.memberships", "application.database_connections", "application.invitations",
        "application.access_requests", "application.query_records", "application.query_results",
        "application.write_confirmations", "application.audit_events",
    }
    session.execute.return_value.one.return_value = (True,) * 10 + (False,)
    assert not ApplicationDatabaseRepository(session).is_ready()


def test_audit_insert_never_requires_select_returning_or_commits():
    session = MagicMock()
    identifier = uuid4()
    AuditEventRepository(session).append(
        event_type="connection_changed", correlation_id=identifier, workspace_id=7, actor_id=8
    )
    statement = session.execute.call_args.args[0]
    compiled = statement.compile(dialect=postgresql.dialect())
    assert str(compiled).startswith("INSERT INTO application.audit_events")
    assert "RETURNING" not in str(compiled)
    assert "SELECT" not in str(compiled)
    assert not compiled.prefetch
    assert "audit_event_id" not in compiled.params
    assert "occurred_at" not in compiled.params
    assert compiled.params["correlation_id"] == identifier
    assert compiled.params["workspace_id"] == 7
    session.commit.assert_not_called()
    session.flush.assert_not_called()


def test_audit_rejects_blank_event_type():
    session = MagicMock()
    with pytest.raises(ValueError):
        AuditEventRepository(session).append(event_type=" ", correlation_id=uuid4())
    session.execute.assert_not_called()


def test_readiness_service_uses_application_session_and_fails_closed():
    database = MagicMock()
    session = database.session.return_value.__enter__.return_value
    session.execute.return_value.one.return_value = (False,)
    with pytest.raises(ApplicationDatabaseConfigurationError):
        ApplicationDatabaseService(database).check_readiness()
    database.session.return_value.__exit__.assert_called_once()
