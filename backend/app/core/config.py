"""Environment-driven application configuration.

All values have safe development defaults so the application can start with
no `.env` file and no API keys. Compose overrides `DATABASE_URL` with the
internal service hostname `db`.
"""

from functools import lru_cache
from urllib.parse import urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "EldenOS API"
    app_version: str = "0.1.0"
    environment: str = "development"

    # Compose injects this value. The default keeps a locally-run uvicorn
    # pointed at the Compose database network rather than localhost.
    database_url: str = (
        "postgresql+psycopg2://elden:elden_dev_password@db:5432/eldenos"
    )
    db_connect_timeout_seconds: int = 3

    # Gemini API configuration (server-side only).
    # The API key must never be exposed to the browser, logs, or API responses.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_enabled: bool = True
    gemini_timeout_seconds: float = 25.0

    # Comma-separated list. `*` is safe here because credentials are not used.
    cors_origins: str = "*"

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key.strip())

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def safe_database_url(self) -> str:
        """Return the database URL with the password redacted, for logging."""
        parts = urlsplit(self.database_url)
        if parts.password is None:
            return self.database_url

        netloc = f"{parts.username}:***@{parts.hostname}"
        if parts.port:
            netloc = f"{netloc}:{parts.port}"
        return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))


@lru_cache
def get_settings() -> Settings:
    return Settings()
