"""Tests for editing and deleting individual plan actions."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _create_sample_plan(client: TestClient) -> dict:
    parsed = client.post(
        "/api/v1/parse",
        json={
            "source_text": (
                "Remind me to take my medicine tomorrow at 8 AM and "
                "prepare a WhatsApp message for Rahul saying I am coming."
            ),
            "reference_datetime": "2026-11-27T09:00:00+05:30",
        },
    ).json()
    res = client.post("/api/v1/plans", json=parsed)
    assert res.status_code == 201
    return res.json()


def test_patch_action_updates_payload_and_reaggregates_status(client: TestClient) -> None:
    plan = _create_sample_plan(client)
    plan_id = plan["id"]
    reminder = plan["actions"][0]
    client.post(f"/api/v1/plans/{plan_id}/confirm")
    client.post(f"/api/v1/plans/{plan_id}/execute")

    patched = client.patch(
        f"/api/v1/plans/{plan_id}/actions/{reminder['id']}",
        json={
            "title": "Take evening medicine",
            "payload": {"description": "Take evening medicine", "time": "20:00"},
        },
    )
    assert patched.status_code == 200
    body = patched.json()
    updated_reminder = body["actions"][0]
    assert updated_reminder["title"] == "Take evening medicine"
    assert updated_reminder["payload"]["time"] == "20:00"
    assert updated_reminder["status"] == "awaiting_device_execution"
    assert body["status"] == "executing"


def test_delete_action_removes_task_and_updates_plan(client: TestClient) -> None:
    plan = _create_sample_plan(client)
    plan_id = plan["id"]
    first_id = plan["actions"][0]["id"]
    second_id = plan["actions"][1]["id"]

    deleted_one = client.delete(f"/api/v1/plans/{plan_id}/actions/{first_id}")
    assert deleted_one.status_code == 200
    assert len(deleted_one.json()["actions"]) == 1
    assert deleted_one.json()["actions"][0]["id"] == second_id

    deleted_two = client.delete(f"/api/v1/plans/{plan_id}/actions/{second_id}")
    assert deleted_two.status_code == 200
    assert deleted_two.json()["actions"] == []
    assert deleted_two.json()["status"] == "cancelled"


def test_list_plans_returns_persistent_history(client: TestClient) -> None:
    first = _create_sample_plan(client)
    second = _create_sample_plan(client)

    listed = client.get("/api/v1/plans?limit=50")
    assert listed.status_code == 200
    ids = [item["id"] for item in listed.json()]
    assert first["id"] in ids
    assert second["id"] in ids
