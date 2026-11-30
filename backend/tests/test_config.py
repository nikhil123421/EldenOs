"""Configuration tests, including credential redaction."""

from app.core.config import Settings


def test_safe_database_url_redacts_password() -> None:
    settings = Settings(
        database_url="postgresql+psycopg2://elden:super_secret@db:5432/eldenos"
    )

    safe = settings.safe_database_url

    assert "super_secret" not in safe
    assert "***" in safe
    assert safe.startswith("postgresql+psycopg2://elden:***@db:5432/")


def test_defaults_do_not_require_api_keys() -> None:
    settings = Settings()

    assert settings.gemini_enabled is True
    assert settings.gemini_api_key == ""
    assert settings.gemini_model == "gemini-2.5-flash"
    assert settings.gemini_configured is False
    assert settings.database_url.startswith("postgresql+psycopg2://")
