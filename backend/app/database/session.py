from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.database.errors import ApplicationDatabaseUnavailable, translate_database_error
from app.database.logging import log_database_event
from app.settings import ApplicationDatabaseSettings


class ApplicationDatabase:
    def __init__(self, settings: ApplicationDatabaseSettings) -> None:
        connect_args = {
            "connect_timeout": settings.connect_timeout,
            "sslmode": settings.sslmode,
            "application_name": "ayda_backend",
            "options": (
                "-c search_path=pg_catalog,application "
                "-c timezone=UTC "
                f"-c statement_timeout={settings.statement_timeout_ms} "
                f"-c lock_timeout={settings.lock_timeout_ms} "
                f"-c idle_in_transaction_session_timeout={settings.idle_transaction_timeout_ms}"
            ),
        }
        if settings.sslrootcert:
            connect_args["sslrootcert"] = settings.sslrootcert
        self.engine = create_engine(
            settings.connection_url(),
            connect_args=connect_args,
            pool_size=settings.pool_size,
            max_overflow=settings.max_overflow,
            pool_timeout=settings.pool_timeout,
            pool_recycle=settings.pool_recycle,
            pool_pre_ping=True,
            pool_use_lifo=True,
            pool_reset_on_return="rollback",
            echo=False,
            echo_pool=False,
            hide_parameters=True,
        )
        self.session_factory = sessionmaker(
            bind=self.engine, class_=Session, autoflush=False,
            expire_on_commit=True, close_resets_only=False
        )
        self._closed = False
        self._disposed = False

    @contextmanager
    def session(self) -> Iterator[Session]:
        if self._closed:
            raise ApplicationDatabaseUnavailable()
        session = None
        try:
            with self.session_factory() as session:
                with session.begin():
                    yield session
        except SQLAlchemyError as error:
            if session is not None:
                try:
                    session.invalidate()
                except SQLAlchemyError as cleanup_error:
                    error = cleanup_error
            safe_error = translate_database_error(error)
            log_database_event("operation_failed", error_code=safe_error.code)
            raise safe_error from None

    def dispose(self) -> None:
        self._closed = True
        if not self._disposed:
            try:
                self.engine.dispose()
            except SQLAlchemyError as error:
                safe_error = translate_database_error(error)
                log_database_event("operation_failed", error_code=safe_error.code)
                raise safe_error from None
            self._disposed = True
            log_database_event("stopped")
