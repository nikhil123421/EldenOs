"""Plan lifecycle API tests."""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Plan
from app.models.enums import ActionStatus, PlanStatus


def plan_payload(**overrides):
    payload = {
        "source_text": (
            "Remind me to take my medicine tomorrow at 8 and add my "
            "doctor's appointment at 10 to my calendar."
        ),
        "summary": "A medicine reminder and a calendar event.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "payload": {"date": "tomorrow", "time": "08:00"},
                "missing_fields": [],
            },
            {
                "action_type": "calendar_event",
                "title": "Doctor's appointment",
                "payload": {"date": "tomorrow", "time": "10:00"},
                "missing_fields": [],
            },
        ],
        "clarifications": [],
    }
    payload.update(overrides)
    return payload


def test_create_plan_returns_pending_confirmation(client: TestClient) -> None:
    response = client.post("/api/v1/plans", json=plan_payload())

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == PlanStatus.PENDING_CONFIRMATION.value
    assert len(body["actions"]) == 2
    assert [action["position"] for action in body["actions"]] == [0, 1]
    assert [action["status"] for action in body["actions"]] == [
        ActionStatus.PENDING_CONFIRMATION.value,
        ActionStatus.PENDING_CONFIRMATION.value,
    ]
    assert body["created_at"] is not None
    assert body["updated_at"] is not None


def test_create_plan_requires_clarification(client: TestClient) -> None:
    payload = plan_payload(
        clarifications=["What should the WhatsApp message say?"],
        actions=[
            {
                "action_type": "whatsapp_message",
                "title": "Message Rahul",
                "payload": {"recipient": "Rahul"},
                "missing_fields": ["message"],
            }
        ],
    )

    response = client.post("/api/v1/plans", json=payload)

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == PlanStatus.NEEDS_CLARIFICATION.value
    assert body["actions"][0]["status"] == ActionStatus.NEEDS_CLARIFICATION.value
    assert body["actions"][0]["missing_fields"] == ["message"]


def test_get_plan(client: TestClient) -> None:
    created = client.post("/api/v1/plans", json=plan_payload()).json()

    response = client.get(f"/api/v1/plans/{created['id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == created["id"]
    assert [action["position"] for action in body["actions"]] == [0, 1]


def test_get_plan_404(client: TestClient) -> None:
    response = client.get(f"/api/v1/plans/{uuid.uuid4()}")

    assert response.status_code == 404
    assert response.json()["detail"] == "Plan not found."


def test_confirm_pending_plan(client: TestClient) -> None:
    created = client.post("/api/v1/plans", json=plan_payload()).json()

    response = client.post(f"/api/v1/plans/{created['id']}/confirm")

    assert response.status_code == 200
    body = response.json()
    assert body["plan"]["status"] == PlanStatus.CONFIRMED.value
    assert [action["status"] for action in body["plan"]["actions"]] == [
        ActionStatus.APPROVED.value,
        ActionStatus.APPROVED.value,
    ]
    assert "awaiting execution" in body["message"]
    assert all(action["result"] is None for action in body["plan"]["actions"])
    assert all(
        action["error_message"] is None for action in body["plan"]["actions"]
    )


def test_confirmed_plan_is_persisted(client: TestClient) -> None:
    created = client.post("/api/v1/plans", json=plan_payload()).json()
    client.post(f"/api/v1/plans/{created['id']}/confirm")

    response = client.get(f"/api/v1/plans/{created['id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == PlanStatus.CONFIRMED.value
    assert [action["status"] for action in body["actions"]] == [
        ActionStatus.APPROVED.value,
        ActionStatus.APPROVED.value,
    ]


def test_confirm_requires_clarification(client: TestClient) -> None:
    payload = plan_payload(
        clarifications=["What time?"],
        actions=[
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "payload": {},
                "missing_fields": ["time"],
            }
        ],
    )
    created = client.post("/api/v1/plans", json=payload).json()

    response = client.post(f"/api/v1/plans/{created['id']}/confirm")

    assert response.status_code == 409
    assert "clarification" in response.json()["detail"].lower()


def test_repeated_confirmation_is_idempotent(client: TestClient) -> None:
    created = client.post("/api/v1/plans", json=plan_payload()).json()

    first = client.post(f"/api/v1/plans/{created['id']}/confirm")
    second = client.post(f"/api/v1/plans/{created['id']}/confirm")

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["plan"]["id"] == created["id"]
    assert len(second.json()["plan"]["actions"]) == 2
    assert [action["status"] for action in second.json()["plan"]["actions"]] == [
        ActionStatus.APPROVED.value,
        ActionStatus.APPROVED.value,
    ]
    assert "already confirmed" in second.json()["message"]


def test_confirm_unknown_plan_404(client: TestClient) -> None:
    response = client.post(f"/api/v1/plans/{uuid.uuid4()}/confirm")

    assert response.status_code == 404


def test_confirm_from_terminal_state_rejected(
    client: TestClient,
    db_session: Session,
) -> None:
    created = client.post("/api/v1/plans", json=plan_payload()).json()
    plan = db_session.get(Plan, uuid.UUID(created["id"]))
    assert plan is not None
    plan.status = PlanStatus.COMPLETED.value
    db_session.commit()

    response = client.post(f"/api/v1/plans/{created['id']}/confirm")

    assert response.status_code == 409
    assert "cannot be confirmed" in response.json()["detail"].lower()


def test_invalid_action_type_rejected(client: TestClient) -> None:
    payload = plan_payload(
        actions=[
            {
                "action_type": "shell_command",
                "title": "Run something",
                "payload": {},
                "missing_fields": [],
            }
        ]
    )

    response = client.post("/api/v1/plans", json=payload)

    assert response.status_code == 422


def test_empty_source_text_rejected(client: TestClient) -> None:
    response = client.post("/api/v1/plans", json=plan_payload(source_text="   "))

    assert response.status_code == 422


def test_no_actions_rejected(client: TestClient) -> None:
    response = client.post("/api/v1/plans", json=plan_payload(actions=[]))

    assert response.status_code == 422


def test_payload_must_be_object(client: TestClient) -> None:
    payload = plan_payload(
        actions=[
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "payload": "not-an-object",
                "missing_fields": [],
            }
        ]
    )

    response = client.post("/api/v1/plans", json=payload)

    assert response.status_code == 422
