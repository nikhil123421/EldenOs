"""Execution orchestration tests."""

import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Plan
from app.models.enums import ActionStatus, PlanStatus

SUCCESS_RESULT = {
    "platform": "android",
    "operation": "notification_scheduled",
    "reference_id": "device-notification-id",
}


def plan_payload(**overrides):
    payload = {
        "source_text": (
            "Remind me to take my medicine tomorrow at 8 AM and add my "
            "doctor's appointment tomorrow at 10 AM to my calendar."
        ),
        "summary": "A medicine reminder and a calendar event.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "payload": {
                    "description": "Take medicine",
                    "date": "2026-11-29",
                    "time": "08:00",
                    "timezone": "Asia/Kolkata",
                },
                "missing_fields": [],
            },
            {
                "action_type": "calendar_event",
                "title": "Doctor's appointment",
                "payload": {
                    "title": "Doctor's appointment",
                    "date": "2026-11-29",
                    "time": "10:00",
                    "timezone": "Asia/Kolkata",
                },
                "missing_fields": [],
            },
        ],
        "clarifications": [],
    }
    payload.update(overrides)
    return payload


def create_plan(client: TestClient, **overrides) -> dict:
    response = client.post("/api/v1/plans", json=plan_payload(**overrides))
    assert response.status_code == 201
    return response.json()


def create_confirmed_plan(client: TestClient, **overrides) -> dict:
    plan = create_plan(client, **overrides)
    response = client.post(f"/api/v1/plans/{plan['id']}/confirm")
    assert response.status_code == 200
    return response.json()["plan"]


def start_execution(client: TestClient, plan_id: str) -> dict:
    response = client.post(f"/api/v1/plans/{plan_id}/execute")
    assert response.status_code == 200
    return response.json()


def submit_result(
    client: TestClient,
    plan_id: str,
    action_id: str,
    status: str,
    result: dict | None = None,
    error_message: str | None = None,
):
    body: dict = {"status": status}
    if result is not None:
        body["result"] = result
    if error_message is not None:
        body["error_message"] = error_message
    return client.post(
        f"/api/v1/plans/{plan_id}/actions/{action_id}/result",
        json=body,
    )


# ---------------------------------------------------------------------------
# Execution start
# ---------------------------------------------------------------------------

def test_confirmed_plan_can_execute(client: TestClient) -> None:
    plan = create_confirmed_plan(client)

    response = client.post(f"/api/v1/plans/{plan['id']}/execute")

    assert response.status_code == 200
    body = response.json()
    assert body["plan_id"] == plan["id"]
    assert body["status"] == PlanStatus.EXECUTING.value
    assert [action["status"] for action in body["actions"]] == [
        ActionStatus.AWAITING_DEVICE_EXECUTION.value,
        ActionStatus.AWAITING_DEVICE_EXECUTION.value,
    ]
    assert [action["id"] for action in body["actions"]] == [
        action["id"] for action in plan["actions"]
    ]
    assert body["actions"][0]["payload"] == plan["actions"][0]["payload"]
    assert all(action["result"] is None for action in body["actions"])


def test_pending_confirmation_cannot_execute(client: TestClient) -> None:
    plan = create_plan(client)

    response = client.post(f"/api/v1/plans/{plan['id']}/execute")

    assert response.status_code == 409
    assert "confirmed" in response.json()["detail"].lower()


def test_needs_clarification_cannot_execute(client: TestClient) -> None:
    plan = create_plan(
        client,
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

    response = client.post(f"/api/v1/plans/{plan['id']}/execute")

    assert response.status_code == 409


def test_execute_unknown_plan_404(client: TestClient) -> None:
    response = client.post(f"/api/v1/plans/{uuid.uuid4()}/execute")

    assert response.status_code == 404


def test_repeated_execution_is_idempotent(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    first = start_execution(client, plan["id"])

    second = client.post(f"/api/v1/plans/{plan['id']}/execute")

    assert second.status_code == 200
    body = second.json()
    assert body["status"] == PlanStatus.EXECUTING.value
    assert [action["id"] for action in body["actions"]] == [
        action["id"] for action in first["actions"]
    ]
    assert [action["status"] for action in body["actions"]] == [
        ActionStatus.AWAITING_DEVICE_EXECUTION.value,
        ActionStatus.AWAITING_DEVICE_EXECUTION.value,
    ]


def test_execute_terminal_plan_returns_state(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    for action in execution["actions"]:
        response = submit_result(
            client,
            plan["id"],
            action["id"],
            "succeeded",
            SUCCESS_RESULT,
        )
        assert response.status_code == 200

    response = client.post(f"/api/v1/plans/{plan['id']}/execute")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == PlanStatus.COMPLETED.value
    assert "already finished" in body["message"].lower()


# ---------------------------------------------------------------------------
# Action results
# ---------------------------------------------------------------------------

def test_successful_result_is_persisted(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action = execution["actions"][0]

    response = submit_result(
        client,
        plan["id"],
        action["id"],
        "succeeded",
        SUCCESS_RESULT,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == PlanStatus.EXECUTING.value
    updated = next(item for item in body["actions"] if item["id"] == action["id"])
    assert updated["status"] == ActionStatus.SUCCEEDED.value
    assert updated["result"] == SUCCESS_RESULT
    assert updated["error_message"] is None


def test_failed_result_is_persisted(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action = execution["actions"][0]

    response = submit_result(
        client,
        plan["id"],
        action["id"],
        "failed",
        error_message="Notification permission denied",
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == PlanStatus.EXECUTING.value
    updated = next(item for item in body["actions"] if item["id"] == action["id"])
    assert updated["status"] == ActionStatus.FAILED.value
    assert updated["error_message"] == "Notification permission denied"
    assert updated["result"] is None


def test_result_for_other_plan_rejected(client: TestClient) -> None:
    plan_a = create_confirmed_plan(client)
    plan_b = create_confirmed_plan(client)
    start_execution(client, plan_a["id"])

    response = submit_result(
        client,
        plan_a["id"],
        plan_b["actions"][0]["id"],
        "succeeded",
        SUCCESS_RESULT,
    )

    assert response.status_code == 404


def test_unknown_action_404(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    start_execution(client, plan["id"])

    response = submit_result(
        client,
        plan["id"],
        str(uuid.uuid4()),
        "succeeded",
        SUCCESS_RESULT,
    )

    assert response.status_code == 404


def test_invalid_status_rejected(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])

    response = submit_result(
        client,
        plan["id"],
        execution["actions"][0]["id"],
        "completed",
        SUCCESS_RESULT,
    )

    assert response.status_code == 422


def test_successful_result_requires_result_data(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action_id = execution["actions"][0]["id"]

    missing = client.post(
        f"/api/v1/plans/{plan['id']}/actions/{action_id}/result",
        json={"status": "succeeded"},
    )
    empty = client.post(
        f"/api/v1/plans/{plan['id']}/actions/{action_id}/result",
        json={"status": "succeeded", "result": {}},
    )
    no_operation = client.post(
        f"/api/v1/plans/{plan['id']}/actions/{action_id}/result",
        json={"status": "succeeded", "result": {"platform": "android"}},
    )

    assert missing.status_code == 422
    assert empty.status_code == 422
    assert no_operation.status_code == 422


def test_failed_result_requires_error(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])

    response = client.post(
        f"/api/v1/plans/{plan['id']}/actions/{execution['actions'][0]['id']}/result",
        json={"status": "failed"},
    )

    assert response.status_code == 422


def test_duplicate_identical_result_is_idempotent(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action = execution["actions"][0]

    first = submit_result(
        client,
        plan["id"],
        action["id"],
        "succeeded",
        SUCCESS_RESULT,
    )
    second = submit_result(
        client,
        plan["id"],
        action["id"],
        "succeeded",
        SUCCESS_RESULT,
    )

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["message"] == "Result already recorded."
    updated = next(
        item for item in second.json()["actions"] if item["id"] == action["id"]
    )
    assert updated["status"] == ActionStatus.SUCCEEDED.value
    assert updated["result"] == SUCCESS_RESULT


def test_conflicting_duplicate_result_rejected(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action = execution["actions"][0]

    first = submit_result(
        client,
        plan["id"],
        action["id"],
        "succeeded",
        SUCCESS_RESULT,
    )
    second = submit_result(
        client,
        plan["id"],
        action["id"],
        "failed",
        error_message="A different outcome",
    )

    assert first.status_code == 200
    assert second.status_code == 409


def test_result_before_execution_rejected(client: TestClient) -> None:
    plan = create_confirmed_plan(client)

    response = submit_result(
        client,
        plan["id"],
        plan["actions"][0]["id"],
        "succeeded",
        SUCCESS_RESULT,
    )

    assert response.status_code == 409


def test_result_for_skipped_action_rejected(
    client: TestClient,
    db_session: Session,
) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    action_id = execution["actions"][0]["id"]

    stored_plan = db_session.get(Plan, uuid.UUID(plan["id"]))
    assert stored_plan is not None
    stored_action = next(
        action for action in stored_plan.actions if str(action.id) == action_id
    )
    stored_action.status = ActionStatus.SKIPPED.value
    db_session.commit()

    response = submit_result(
        client,
        plan["id"],
        action_id,
        "succeeded",
        SUCCESS_RESULT,
    )

    assert response.status_code == 409


# ---------------------------------------------------------------------------
# Plan aggregation
# ---------------------------------------------------------------------------

def test_all_successful_actions_complete_plan(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    for action in execution["actions"]:
        response = submit_result(
            client,
            plan["id"],
            action["id"],
            "succeeded",
            SUCCESS_RESULT,
        )
        assert response.status_code == 200

    response = client.get(f"/api/v1/plans/{plan['id']}")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == PlanStatus.COMPLETED.value
    assert all(
        action["status"] == ActionStatus.SUCCEEDED.value
        for action in body["actions"]
    )


def test_mixed_results_partially_complete_plan(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])

    submit_result(
        client,
        plan["id"],
        execution["actions"][0]["id"],
        "succeeded",
        SUCCESS_RESULT,
    )
    response = submit_result(
        client,
        plan["id"],
        execution["actions"][1]["id"],
        "failed",
        error_message="Calendar permission denied",
    )

    assert response.status_code == 200
    assert response.json()["status"] == PlanStatus.PARTIALLY_COMPLETED.value


def test_all_failed_actions_fail_plan(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])
    for action in execution["actions"]:
        response = submit_result(
            client,
            plan["id"],
            action["id"],
            "failed",
            error_message="Device unavailable",
        )
        assert response.status_code == 200

    response = client.get(f"/api/v1/plans/{plan['id']}")

    assert response.status_code == 200
    assert response.json()["status"] == PlanStatus.FAILED.value


def test_pending_action_keeps_plan_executing(client: TestClient) -> None:
    plan = create_confirmed_plan(client)
    execution = start_execution(client, plan["id"])

    submit_result(
        client,
        plan["id"],
        execution["actions"][0]["id"],
        "succeeded",
        SUCCESS_RESULT,
    )

    response = client.get(f"/api/v1/plans/{plan['id']}")

    assert response.status_code == 200
    assert response.json()["status"] == PlanStatus.EXECUTING.value


# ---------------------------------------------------------------------------
# Safety
# ---------------------------------------------------------------------------

def test_execution_start_does_not_mark_actions_succeeded(
    client: TestClient,
) -> None:
    plan = create_confirmed_plan(client)

    execution = start_execution(client, plan["id"])

    assert all(
        action["status"] == ActionStatus.AWAITING_DEVICE_EXECUTION.value
        for action in execution["actions"]
    )
    assert all(action["result"] is None for action in execution["actions"])
    assert all(
        action["status"] != ActionStatus.SUCCEEDED.value
        for action in execution["actions"]
    )
