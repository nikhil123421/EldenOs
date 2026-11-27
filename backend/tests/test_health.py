"""Tests for the health and ping endpoints.

The database check is monkeypatched so these tests do not require PostgreSQL.
The real connectivity path is exercised by the Docker Compose verification.
"""

from fastapi.testclient import TestClient

from app.api.routes import health as health_module
from app.main import app

client = TestClient(app)


def test_health_ok(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database", lambda: True)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}


def test_health_reports_database_failure(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database", lambda: False)

    response = client.get("/health")

    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "db": "unavailable"}


def test_ping_ok(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database", lambda: True)

    response = client.get("/api/v1/ping")

    assert response.status_code == 200
    body = response.json()
    assert body["service"] == "eldenos-api"
    assert body["status"] == "ok"
    assert body["db"] == "ok"


def test_ping_reports_database_failure(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database", lambda: False)

    response = client.get("/api/v1/ping")

    assert response.status_code == 200
    assert response.json()["status"] == "degraded"
    assert response.json()["db"] == "unavailable"


def test_health_never_leaks_credentials(monkeypatch) -> None:
    monkeypatch.setattr(health_module, "check_database", lambda: False)

    response = client.get("/health")

    assert "elden_dev_password" not in response.text
    assert "postgresql" not in response.text
