"""API tests for POST /api/v1/parse."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Plan

REFERENCE = "2026-11-27T09:00:00+05:30"


def test_parse_success(client: TestClient) -> None:
    response = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow at 8 AM.",
            "reference_datetime": REFERENCE,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["source_text"] == "Remind me to take my medicine tomorrow at 8 AM."
    assert len(body["actions"]) == 1
    assert body["actions"][0]["action_type"] == "reminder"
    assert body["actions"][0]["payload"]["date"] == "2026-11-28"
    assert body["actions"][0]["payload"]["time"] == "08:00"


def test_parse_multiple_actions(client: TestClient) -> None:
    response = client.post(
        "/api/v1/parse",
        json={
            "source_text": (
                "Remind me to take my medicine tomorrow at 8 AM, add my "
                "doctor's appointment tomorrow at 10 AM to my calendar, and "
                "prepare a WhatsApp message for Rahul saying I will meet him "
                "after the appointment."
            ),
            "reference_datetime": REFERENCE,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert [action["action_type"] for action in body["actions"]] == [
        "reminder",
        "calendar_event",
        "whatsapp_message",
    ]


def test_parse_clarification(client: TestClient) -> None:
    response = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow.",
            "reference_datetime": REFERENCE,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["actions"][0]["missing_fields"] == ["time"]
    assert body["clarifications"]


def test_parse_empty_request(client: TestClient) -> None:
    response = client.post("/api/v1/parse", json={"source_text": ""})
    assert response.status_code == 422


def test_parse_blank_request(client: TestClient) -> None:
    response = client.post("/api/v1/parse", json={"source_text": "   "})
    assert response.status_code == 422


def test_parse_too_long(client: TestClient) -> None:
    response = client.post("/api/v1/parse", json={"source_text": "a" * 4001})
    assert response.status_code == 422


def test_parse_unsupported(client: TestClient) -> None:
    response = client.post(
        "/api/v1/parse",
        json={"source_text": "What is the weather today?"},
    )

    assert response.status_code == 422
    assert "could not identify" in response.json()["detail"].lower()


def test_parse_does_not_persist(client: TestClient, db_session: Session) -> None:
    response = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow at 8 AM.",
            "reference_datetime": REFERENCE,
        },
    )

    assert response.status_code == 200
    assert db_session.query(Plan).count() == 0


def test_parse_draft_is_accepted_by_plans(client: TestClient) -> None:
    parsed = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow at 8 AM.",
            "reference_datetime": REFERENCE,
        },
    ).json()

    created = client.post("/api/v1/plans", json=parsed)

    assert created.status_code == 201
    body = created.json()
    assert body["status"] == "pending_confirmation"
    assert body["actions"][0]["status"] == "pending_confirmation"
    assert body["actions"][0]["result"] is None
