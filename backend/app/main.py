from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

from anyio import CancelScope
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.database.errors import (
    ApplicationDatabaseBusy,
    ApplicationDatabaseConfigurationError,
    ApplicationDatabaseConflict,
    ApplicationDatabaseError,
    ApplicationDatabaseUnavailable,
    translate_database_error,
)
from app.database.logging import (
    configure_database_logging,
    correlation_id,
    log_database_event,
)
from app.database.session import ApplicationDatabase
from app.services.application_database import ApplicationDatabaseService
from app.settings import ApplicationDatabaseSettings


def create_app(settings: ApplicationDatabaseSettings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        configure_database_logging()
        token = correlation_id.set(uuid4())
        database = None
        try:
            try:
                configuration = settings if settings is not None else ApplicationDatabaseSettings()
            except ValidationError:
                log_database_event("configuration_invalid", error_code="invalid_configuration")
                raise RuntimeError("Application database configuration is invalid.") from None
            try:
                database = ApplicationDatabase(configuration)
                await run_in_threadpool(ApplicationDatabaseService(database).check_readiness)
            except (ApplicationDatabaseError, SQLAlchemyError) as error:
                safe_error = (
                    translate_database_error(error) if isinstance(error, SQLAlchemyError) else error
                )
                log_database_event("startup_failed", error_code=safe_error.code)
                raise RuntimeError("Application database is not ready.") from None
            application.state.application_database = database
            log_database_event("ready")
            yield
        finally:
            try:
                if database is not None:
                    with CancelScope(shield=True):
                        try:
                            await run_in_threadpool(database.dispose)
                        except (ApplicationDatabaseError, SQLAlchemyError):
                            raise RuntimeError("Application database shutdown failed.") from None
            finally:
                application.state.application_database = None
                correlation_id.reset(token)

    application = FastAPI(title="Ask Your Database Agent", lifespan=lifespan, debug=False)

    @application.middleware("http")
    async def attach_correlation_id(request: Request, call_next):
        identifier = uuid4()
        token = correlation_id.set(identifier)
        try:
            response = await call_next(request)
            response.headers["X-Correlation-ID"] = str(identifier)
            return response
        finally:
            correlation_id.reset(token)

    @application.exception_handler(ApplicationDatabaseError)
    async def database_error_handler(request: Request, error: ApplicationDatabaseError):
        return JSONResponse(
            status_code=503 if request.url.path == "/health/ready" else {
                ApplicationDatabaseUnavailable: 503,
                ApplicationDatabaseBusy: 503,
                ApplicationDatabaseConfigurationError: 503,
                ApplicationDatabaseConflict: 409,
            }.get(type(error), 500),
            content={"error": {
                "code": error.code,
                "message": "Application database operation could not be completed.",
                "correlation_id": str(correlation_id.get()),
                "field_errors": [],
            }},
        )

    @application.get("/health/live", include_in_schema=False)
    def liveness() -> dict[str, str]:
        return {"status": "alive"}

    @application.get("/health/ready", include_in_schema=False)
    def readiness(request: Request) -> dict[str, str]:
        ApplicationDatabaseService(request.app.state.application_database).check_readiness()
        return {"status": "ready"}

    return application


app = create_app()
