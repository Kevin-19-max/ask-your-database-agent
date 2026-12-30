from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

Environment = Literal["development", "test", "production"]


class ApiSettings(BaseSettings):
    """Process-wide API settings (AYDA_*). Defaults are the safe production values."""

    model_config = SettingsConfigDict(
        env_prefix="AYDA_", extra="ignore", frozen=True, hide_input_in_errors=True
    )

    environment: Environment = "production"
    # Development-only persona selection. NOT authentication: any caller can pick any persona.
    dev_personas: bool = False

    @model_validator(mode="after")
    def personas_only_in_development(self) -> "ApiSettings":
        if self.dev_personas and self.environment != "development":
            raise ValueError("Development personas require AYDA_ENVIRONMENT=development")
        return self

    @property
    def plaintext_history_allowed(self) -> bool:
        # Encryption at rest (SRS NFR-003) is deferred; unencrypted history is refused in
        # production so a deployment cannot silently store plaintext.
        return self.environment in ("development", "test")
