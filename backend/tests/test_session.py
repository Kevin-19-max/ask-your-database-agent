from asyncio import CancelledError
from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import IntegrityError, OperationalError

from app.database.errors import (
    ApplicationDatabaseConflict,
    ApplicationDatabaseError,
    ApplicationDatabaseUnavailable,
)
from app.database.logging import DatabaseLogFormatter
from app.database.session import ApplicationDatabase


def mocked_database(monkeypatch, settings):
    database = ApplicationDatabase(settings)
    factory = MagicMock()
    session = factory.return_value.__enter__.return_value
    monkeypatch.setattr(database, "session_factory", factory)
    return database, factory, session


def test_engine_is_postgresql_psycopg_and_has_bounded_pool(settings):
    database = ApplicationDatabase(settings)
    try:
        assert database.engine.dialect.name == "postgresql"
        assert database.engine.dialect.driver == "psycopg"
        assert database.engine.pool.size() == settings.pool_size
        assert database.engine.pool.checkedout() == 0
        assert database.engine.hide_parameters
        assert not database.engine.echo
        assert not database.session_factory.kw["autoflush"]
        assert database.session_factory.kw["expire_on_commit"]
        assert database.session_factory.kw["close_resets_only"] is False
    finally:
        database.dispose()


def test_engine_connect_options_are_bounded_and_not_workspace_config(monkeypatch, settings):
    create_engine = MagicMock()
    monkeypatch.setattr("app.database.session.create_engine", create_engine)
    database = ApplicationDatabase(settings)
    args, kwargs = create_engine.call_args
    assert args[0].database == "ask_your_database_agent"
    assert args[0].drivername == "postgresql+psycopg"
    assert kwargs["connect_args"]["connect_timeout"] == 10
    assert "statement_timeout=30000" in kwargs["connect_args"]["options"]
    assert "idle_in_transaction_session_timeout=60000" in kwargs["connect_args"]["options"]
    assert kwargs["pool_pre_ping"]
    assert kwargs["pool_reset_on_return"] == "rollback"
    assert kwargs["pool_size"] == settings.pool_size
    assert kwargs["max_overflow"] == settings.max_overflow
    assert kwargs["pool_timeout"] == settings.pool_timeout
    assert kwargs["pool_recycle"] == settings.pool_recycle
    assert kwargs["echo"] is False and kwargs["echo_pool"] is False
    database.dispose()
    database.dispose()
    create_engine.return_value.dispose.assert_called_once()
    with pytest.raises(ApplicationDatabaseUnavailable):
        with database.session():
            pytest.fail("Disposed databases must not reopen")


def test_engine_passes_certificate_verification_defaults_and_ca_path(monkeypatch):
    from app.settings import ApplicationDatabaseSettings

    configuration = ApplicationDatabaseSettings(
        host="app.example.invalid", user="service", password="unit-only",
        sslrootcert="C:/certificates/test-ca.pem",
    )
    create_engine = MagicMock()
    monkeypatch.setattr("app.database.session.create_engine", create_engine)
    database = ApplicationDatabase(configuration)
    options = create_engine.call_args.kwargs["connect_args"]
    assert options["sslmode"] == "verify-full"
    assert options["sslrootcert"] == "C:/certificates/test-ca.pem"
    database.dispose()


def test_session_success_ends_transaction_then_closes(monkeypatch, settings):
    database, factory, session = mocked_database(monkeypatch, settings)
    with database.session() as actual:
        assert actual is session
    session.begin.assert_called_once()
    session.begin.return_value.__exit__.assert_called_once_with(None, None, None)
    factory.return_value.__exit__.assert_called_once_with(None, None, None)
    session.commit.assert_not_called()
    database.dispose()


@pytest.mark.parametrize("exception", [ValueError("test failure"), KeyboardInterrupt(), CancelledError()])
def test_session_error_or_cancellation_reaches_rollback_and_close(monkeypatch, settings, exception):
    database, factory, session = mocked_database(monkeypatch, settings)
    with pytest.raises(type(exception)):
        with database.session():
            raise exception
    assert session.begin.return_value.__exit__.call_args.args[0] is type(exception)
    assert factory.return_value.__exit__.call_args.args[0] is type(exception)
    database.dispose()


def test_flush_failure_is_sanitized_after_rollback(monkeypatch, settings, caplog):
    database, factory, session = mocked_database(monkeypatch, settings)
    monkeypatch.setattr("app.database.logging.logger.handlers", [caplog.handler])
    error = IntegrityError("SQL_WITH_SECRET", {"password": "SECRET_VALUE"}, Exception("SECRET_VALUE"))
    session.flush.side_effect = error
    with pytest.raises(ApplicationDatabaseConflict) as caught:
        with database.session() as actual:
            actual.flush()
    assert "SECRET_VALUE" not in str(caught.value)
    assert caught.value.__suppress_context__
    assert session.begin.return_value.__exit__.call_args.args[0] is IntegrityError
    factory.return_value.__exit__.assert_called_once()
    assert any(record.message == "operation_failed" for record in caplog.records)
    assert "SECRET_VALUE" not in caplog.text
    assert "SQL_WITH_SECRET" not in caplog.text
    database.dispose()


def test_commit_failure_is_sanitized_and_session_closed(monkeypatch, settings):
    database, factory, session = mocked_database(monkeypatch, settings)
    session.begin.return_value.__exit__.side_effect = OperationalError(
        "SECRET_SQL", {}, Exception("SECRET_VALUE"), connection_invalidated=True
    )
    with pytest.raises(ApplicationDatabaseUnavailable):
        with database.session():
            pass
    factory.return_value.__exit__.assert_called_once()
    database.dispose()


def test_connection_acquisition_failure_is_sanitized(monkeypatch, settings):
    database = ApplicationDatabase(settings)
    factory = MagicMock(side_effect=OperationalError("SECRET_SQL", {}, Exception("SECRET_VALUE")))
    monkeypatch.setattr(database, "session_factory", factory)
    with pytest.raises(ApplicationDatabaseError) as caught:
        with database.session():
            pass
    assert "SECRET" not in str(caught.value)
    database.dispose()


def test_failed_disposal_is_safe_retryable_and_still_rejects_new_sessions(monkeypatch, settings):
    database = ApplicationDatabase(settings)
    dispose = MagicMock(side_effect=[OperationalError("SECRET_SQL", {}, Exception("SECRET")), None])
    monkeypatch.setattr(database.engine, "dispose", dispose)
    with pytest.raises(ApplicationDatabaseUnavailable) as caught:
        database.dispose()
    assert "SECRET" not in str(caught.value)
    with pytest.raises(ApplicationDatabaseUnavailable):
        with database.session():
            pytest.fail("Shutdown must reject new sessions even when disposal fails")
    database.dispose()
    database.dispose()
    assert dispose.call_count == 2


@pytest.mark.parametrize("failure_at", ["rollback", "close"])
def test_cleanup_failure_attempts_session_invalidation(monkeypatch, settings, failure_at):
    database, factory, session = mocked_database(monkeypatch, settings)
    error = OperationalError("SECRET_SQL", {}, Exception("SECRET"), connection_invalidated=True)
    if failure_at == "rollback":
        session.begin.return_value.__exit__.side_effect = error
    else:
        factory.return_value.__exit__.side_effect = error
    with pytest.raises(ApplicationDatabaseUnavailable):
        with database.session():
            raise ValueError("Original operation failed")
    session.invalidate.assert_called_once()
    factory.return_value.__exit__.assert_called_once()
    database.dispose()


@pytest.mark.parametrize("failure", [None, ValueError("Operation failed"), CancelledError()])
def test_real_sqlalchemy_session_transaction_events_without_a_database(monkeypatch, settings, failure):
    from sqlalchemy import event
    from sqlalchemy.exc import InvalidRequestError

    database = ApplicationDatabase(settings)
    session = database.session_factory()
    events = []
    event.listen(session, "after_commit", lambda session: events.append("commit"))
    event.listen(session, "after_rollback", lambda session: events.append("rollback"))
    monkeypatch.setattr(database, "session_factory", lambda: session)
    try:
        if failure is not None:
            with pytest.raises(type(failure)):
                with database.session() as actual:
                    assert actual.in_transaction()
                    raise failure
        else:
            with database.session() as actual:
                assert actual.in_transaction()
        assert events == ["rollback" if failure is not None else "commit"]
        assert not session.in_transaction()
        assert database.engine.pool.checkedout() == 0
        with pytest.raises(InvalidRequestError):
            session.begin()
    finally:
        database.dispose()


def test_formatter_drops_raw_exception_and_unapproved_extra_fields():
    import json
    import logging

    record = logging.LogRecord("ayda.database", logging.ERROR, __file__, 1, "operation_failed", (), None)
    record.password = "SECRET_VALUE"
    record.exc_info = (RuntimeError, RuntimeError("SECRET_VALUE"), None)
    payload = json.loads(DatabaseLogFormatter().format(record))
    assert payload["event"] == "operation_failed"
    assert "SECRET_VALUE" not in json.dumps(payload)
    assert set(payload) == {"timestamp", "level", "component", "event", "correlation_id", "error_code"}


def test_actual_json_log_output_rejects_arbitrary_messages_and_error_fields():
    import io
    import json
    import logging
    from uuid import uuid4

    from app.database.logging import configure_database_logging, logger

    configure_database_logging()
    configure_database_logging()
    assert len(logger.handlers) == 1
    assert not logger.propagate
    output = io.StringIO()
    logger.handlers[0].setStream(output)
    identifier = uuid4()
    logger.error("Database password: %s", "SECRET_VALUE", extra={
        "error_code": "SECRET_VALUE", "correlation_id": "SECRET_VALUE"
    })
    logger.info("ready", extra={"correlation_id": identifier})
    records = [json.loads(line) for line in output.getvalue().splitlines()]
    assert "SECRET_VALUE" not in output.getvalue()
    assert records[0]["event"] == "unrecognized_event"
    assert records[0]["error_code"] == "application_database_error"
    assert records[0]["correlation_id"] is None
    assert records[1]["event"] == "ready"
    assert records[1]["correlation_id"] == str(identifier)
    for name in ("sqlalchemy.engine", "sqlalchemy.pool"):
        sql_logger = logging.getLogger(name)
        assert not sql_logger.isEnabledFor(logging.CRITICAL)
        assert not sql_logger.propagate
