from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL


class ApplicationDatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AYDA_APP_DB_", extra="ignore", frozen=True, hide_input_in_errors=True
    )

    host: str = Field(min_length=1, repr=False)
    port: int = Field(default=5432, ge=1, le=65535)
    name: Literal["ask_your_database_agent"] = "ask_your_database_agent"
    user: str = Field(min_length=1, repr=False)
    password: SecretStr = Field(repr=False)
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

    @field_validator("password")
    @classmethod
    def require_password(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value():
            raise ValueError("Application database password is required")
        return value

    @field_validator("host", "user")
    @classmethod
    def require_single_value(cls, value: str) -> str:
        if value != value.strip() or any(ord(char) < 32 for char in value):
            raise ValueError("Expected a single nonblank connection field")
        return value

    def connection_url(self) -> URL:
        return URL.create(
            "postgresql+psycopg",
            username=self.user,
            password=self.password.get_secret_value(),
            host=self.host,
            port=self.port,
            database=self.name,
        )
