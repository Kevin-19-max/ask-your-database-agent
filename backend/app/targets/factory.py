from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.targets.base import QueryLimits, TargetDatabaseAdapter, TargetProviderNotImplemented
from app.targets.sqlite import DATABASE_NAME, SQLiteTargetAdapter


class TargetDatabaseSettings(BaseSettings):
    """Target-database settings (AYDA_TARGET_*), independent of the application database."""

    model_config = SettingsConfigDict(
        env_prefix="AYDA_TARGET_", extra="ignore", frozen=True, hide_input_in_errors=True
    )

    provider: Literal["sqlite", "postgresql"] = "sqlite"
    sqlite_root: Path = Field(default=Path("data/targets"), repr=False)
    # V1 uses exactly one configured target database for the single workspace.
    sqlite_database: str | None = Field(default=None, repr=False)
    busy_timeout_ms: int = Field(default=5000, ge=1, le=60000)
    statement_timeout_ms: int = Field(default=30000, ge=1, le=300000)
    max_rows: int = Field(default=1000, ge=1, le=100000)
    max_bytes: int = Field(default=5 * 1024 * 1024, ge=1, le=100 * 1024 * 1024)

    @field_validator("sqlite_database")
    @classmethod
    def database_label(cls, value: str | None) -> str | None:
        if value is not None and not DATABASE_NAME.fullmatch(value):
            raise ValueError("Expected a target database filename, not a path")
        return value

    def limits(self) -> QueryLimits:
        return QueryLimits(
            max_rows=self.max_rows, max_bytes=self.max_bytes, timeout_ms=self.statement_timeout_ms
        )


def create_target_adapter(
    settings: TargetDatabaseSettings, *, database_name: str, application_file: Path | None = None
) -> TargetDatabaseAdapter:
    if settings.provider == "sqlite":
        return SQLiteTargetAdapter(
            root=settings.sqlite_root,
            application_file=application_file,
            database_name=database_name,
            busy_timeout_ms=settings.busy_timeout_ms,
        )
    # The PostgreSQL target adapter (read-only role, statement_timeout, TLS) is planned.
    raise TargetProviderNotImplemented()
