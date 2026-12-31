import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import uuid4

from anyio import CancelScope
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.agent.provider import ProviderSettings, SqlProvider, create_provider
from app.api.errors import install_error_handlers
from app.api.v1.routes import router as v1_router
from app.api.v1.runtime import V1Runtime
from app.core.config import ApiSettings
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
from app.history.codec import PlaintextHistoryCodec
from app.identity import DevelopmentPersonaProvider, NoIdentityProvider
from app.services.application_database import ApplicationDatabaseService
from app.settings import ApplicationDatabaseSettings
from app.targets.factory import TargetDatabaseSettings

api_logger = logging.getLogger("ayda.api")


def build_runtime(
    api: ApiSettings, targets: TargetDatabaseSettings, provider: SqlProvider | None, configuration: ApplicationDatabaseSettings
) -> V1Runtime:
    if api.dev_personas:
        api_logger.warning(
            "Development persona selection is enabled. This is not authentication; "
            "never expose this server beyond the local machine."
        )
    return V1Runtime(
        identity=DevelopmentPersonaProvider() if api.dev_personas else NoIdentityProvider(),
        targets=targets,
        provider=provider or create_provider(ProviderSettings()),
        application_file=configuration.sqlite_file() if configuration.provider == "sqlite" else None,
        codec=PlaintextHistoryCodec() if api.plaintext_history_allowed else None,
    )


def create_app(
    settings: ApplicationDatabaseSettings | None = None,
    *,
    api_settings: ApiSettings | None = None,
    target_settings: TargetDatabaseSettings | None = None,
    provider: SqlProvider | None = None,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        configure_database_logging()
        token = correlation_id.set(uuid4())
        database = None
        try:
            try:
                configuration = settings if settings is not None else ApplicationDatabaseSettings()
                v1_runtime = build_runtime(
                    api_settings if api_settings is not None else ApiSettings(),
                    target_settings if target_settings is not None else TargetDatabaseSettings(),
                    provider,
                    configuration,
                )
            except ValidationError:
                log_database_event("configuration_invalid", error_code="invalid_configuration")
                raise RuntimeError("Application database configuration is invalid.") from None
            try:
                targets = v1_runtime.targets
                if configuration.provider == targets.provider == "sqlite" and targets.sqlite_database:
                    target = targets.sqlite_root.expanduser() / targets.sqlite_database
                    app_file = configuration.sqlite_file()
                    if target.exists() and app_file.exists() and target.samefile(app_file):
                        raise RuntimeError("The target and application databases must be different files.")
                database = ApplicationDatabase(configuration)
                await run_in_threadpool(ApplicationDatabaseService(database).check_readiness)
            except (ApplicationDatabaseError, SQLAlchemyError) as error:
                safe_error = (
                    translate_database_error(error) if isinstance(error, SQLAlchemyError) else error
                )
                log_database_event("startup_failed", error_code=safe_error.code)
                raise RuntimeError("Application database is not ready.") from None
            application.state.application_database = database
            application.state.v1 = v1_runtime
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
                application.state.v1 = None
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

    install_error_handlers(application)
    application.include_router(v1_router)
    return application


app = create_app()
