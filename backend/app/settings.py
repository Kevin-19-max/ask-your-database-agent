from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL

DatabaseProvider = Literal["postgresql", "sqlite"]


class ApplicationDatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AYDA_APP_DB_", extra="ignore", frozen=True, hide_input_in_errors=True
    )

    provider: DatabaseProvider = "postgresql"
    host: str | None = Field(default=None, min_length=1, repr=False)
    port: int = Field(default=5432, ge=1, le=65535)
    name: Literal["ask_your_database_agent"] = "ask_your_database_agent"
    user: str | None = Field(default=None, min_length=1, repr=False)
    password: SecretStr | None = Field(default=None, repr=False)
    sslmode: Literal["verify-full", "verify-ca", "require", "disable"] = "verify-full"
    sslrootcert: str = Field(default="", repr=False)
    connect_timeout: int = Field(default=10, ge=1, le=60)
    pool_size: int = Field(default=5, ge=1, le=100)
    max_overflow: int = Field(default=5, ge=0, le=100)
    pool_timeout: int = Field(default=10, ge=1, le=60)
    pool_recycle: int = Field(default=1800, ge=1)
    statement_timeout_ms: int = Field(default=30000, ge=1)
    lock_timeout_ms: int = Field(default=5000, ge=1)
    idle_transaction_timeout_ms: int = Field(default=60000, ge=1)
    sqlite_path: Path = Field(default=Path("data/ask_your_database_agent.db"), repr=False)
    sqlite_busy_timeout_ms: int = Field(default=5000, ge=1, le=60000)

    @field_validator("password")
    @classmethod
    def require_password(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None and not value.get_secret_value():
            raise ValueError("Application database password is required")
        return value

    @field_validator("host", "user")
    @classmethod
    def require_single_value(cls, value: str | None) -> str | None:
        if value is not None and (
            value != value.strip() or any(ord(char) < 32 for char in value)
        ):
            raise ValueError("Expected a single nonblank connection field")
        return value

    @field_validator("sqlite_path")
    @classmethod
    def require_file_path(cls, value: Path) -> Path:
        text = str(value)
        if not value.name or not text.strip() or text.strip() == ":memory:" or text.startswith("file:") or any(
            ord(char) < 32 for char in text
        ):
            raise ValueError("Expected a SQLite database file path")
        return value

    @model_validator(mode="after")
    def require_provider_fields(self) -> "ApplicationDatabaseSettings":
        if self.provider == "postgresql" and (
            self.host is None or self.user is None or self.password is None
        ):
            raise ValueError("PostgreSQL requires host, user and password")
        return self

    def sqlite_file(self) -> Path:
        return self.sqlite_path.expanduser().resolve()

    def connection_url(self) -> URL:
        if self.provider == "sqlite":
            return URL.create("sqlite+pysqlite")
        assert self.password is not None
        return URL.create(
            "postgresql+psycopg",
            username=self.user,
            password=self.password.get_secret_value(),
            host=self.host,
            port=self.port,
            database=self.name,
        )
