"""Tests for Gemini multilingual intent understanding and safe fallback.

All Gemini SDK calls are mocked so no real quota is consumed.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from google.genai import errors as genai_errors

from app.core.config import Settings, get_settings
from app.main import app
from app.services import gemini_parser
from app.services.parser import UnsupportedInstructionError

KOLKATA = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")
CONTROLLED_NOW = datetime(2026, 11, 27, 9, 0, tzinfo=KOLKATA)  # Friday
FAKE_GEMINI_KEY = "AIzaSy-test-secret-do-not-leak-99999"


class _StubModels:
    def __init__(self, handler):
        self._handler = handler
        self.calls: list[dict] = []

    def generate_content(self, **kwargs):
        self.calls.append(kwargs)
        return self._handler(kwargs)


class _StubClient:
    def __init__(self, handler):
        self.models = _StubModels(handler)


def _settings(api_key: str = FAKE_GEMINI_KEY, enabled: bool = True) -> Settings:
    return Settings(
        gemini_api_key=api_key,
        gemini_model="gemini-2.5-flash",
        gemini_enabled=enabled,
    )


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.pop(get_settings, None)


def test_hindi_reminder_understanding() -> None:
    payload = {
        "understood": True,
        "summary": "1 action: reminder to take medicine tomorrow at 8:00 AM.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "दवाई लेना",
                "description": "दवाई लेना",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            }
        ],
        "clarifications": [],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "कल सुबह 8 बजे मुझे दवाई लेने की याद दिलाना।",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    assert len(plan.actions) == 1
    action = plan.actions[0]
    assert action.action_type.value == "reminder"
    assert action.payload["date"] == "2026-11-28"
    assert action.payload["time"] == "08:00"
    assert action.payload["timezone"] == "Asia/Kolkata"
    assert "2026-11-27" in client.models.calls[0]["config"].system_instruction


def test_hinglish_reminder_understanding() -> None:
    payload = {
        "understood": True,
        "summary": "1 action: medicine reminder tomorrow at 8:00 AM.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "description": "medicine lene ka reminder",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            }
        ],
        "clarifications": [],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "Kal subah 8 baje mujhe medicine lene ka reminder laga dena.",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    assert plan.actions[0].action_type.value == "reminder"
    assert plan.actions[0].payload["date"] == "2026-11-28"
    assert plan.actions[0].payload["time"] == "08:00"


def test_english_reminder_understanding() -> None:
    payload = {
        "understood": True,
        "summary": "1 action: take medicine tomorrow at 8:00 AM.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Take my medicine",
                "description": "take my medicine",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            }
        ],
        "clarifications": [],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "Remind me to take my medicine tomorrow at 8 in the morning.",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    assert plan.actions[0].payload["description"] == "take my medicine"
    assert plan.actions[0].payload["time"] == "08:00"


def test_hindi_multi_action_understanding() -> None:
    payload = {
        "understood": True,
        "summary": "3 actions: medicine reminder, doctor appointment, and WhatsApp message to Rahul.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "दवाई लेना",
                "description": "दवाई लेना",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            },
            {
                "action_type": "calendar_event",
                "title": "डॉक्टर का appointment",
                "event_title": "डॉक्टर का appointment",
                "date": "2026-11-28",
                "time": "10:00",
                "missing_fields": [],
            },
            {
                "action_type": "whatsapp_message",
                "title": "Message राहुल",
                "recipient_name": "राहुल",
                "message_body": "मैं appointment के बाद मिलूंगा",
                "missing_fields": [],
            },
        ],
        "clarifications": [],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "कल सुबह 8 बजे दवाई लेने की याद दिलाना, 10 बजे डॉक्टर का appointment calendar में डालना और राहुल को WhatsApp पर message तैयार करना कि मैं appointment के बाद मिलूंगा।",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    assert [a.action_type.value for a in plan.actions] == [
        "reminder",
        "calendar_event",
        "whatsapp_message",
    ]
    assert plan.actions[1].payload["title"] == "डॉक्टर का appointment"
    assert plan.actions[2].payload["recipient_name"] == "राहुल"
    assert "appointment के बाद मिलूंगा" in plan.actions[2].payload["message_body"]


def test_hinglish_and_mixed_language_multi_action_extraction() -> None:
    payload = {
        "understood": True,
        "summary": "3 actions extracted.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Medicine",
                "description": "medicine",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            },
            {
                "action_type": "calendar_event",
                "title": "Doctor appointment",
                "event_title": "Doctor appointment",
                "date": "2026-11-28",
                "time": "10:00",
                "location": "Apollo Clinic",
                "missing_fields": [],
            },
            {
                "action_type": "whatsapp_message",
                "title": "Message Rahul",
                "recipient_name": "Rahul",
                "message_body": "main appointment ke baad milunga",
                "missing_fields": [],
            },
        ],
        "clarifications": [],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "Kal subah 8 baje medicine ka reminder laga do, 10 baje doctor appointment Apollo Clinic mein calendar mein add kar do aur Rahul ko WhatsApp message prepare kar do ki main appointment ke baad milunga.",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    assert len(plan.actions) == 3
    assert plan.actions[1].payload["location"] == "Apollo Clinic"
    assert plan.actions[2].payload["message_body"] == "main appointment ke baad milunga"


def test_missing_required_fields_and_ambiguous_am_pm() -> None:
    payload = {
        "understood": True,
        "summary": "1 action needing clarification.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "Take medicine",
                "description": "take medicine",
                "date": "2026-11-29",  # Parso relative to Friday Nov 27
                "time": "08:00",  # Even if model puts a time, time_period flag must suppress it!
                "missing_fields": ["time_period"],
            }
        ],
        "clarifications": ["Did you mean 8:00 AM or 8:00 PM?"],
    }
    client = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))

    plan = gemini_parser.parse_with_gemini(
        "Parso 8 baje dawai ka reminder laga dena.",
        settings=_settings(),
        reference=CONTROLLED_NOW,
        client_factory=lambda _s: client,
    )

    action = plan.actions[0]
    assert action.payload["date"] == "2026-11-29"
    assert "time" not in action.payload
    assert "time_period" in action.missing_fields
    assert "8:00 AM or 8:00 PM" in plan.clarifications[0]


def test_invalid_gemini_response_raises_invalid_error() -> None:
    client = _StubClient(lambda _kw: SimpleNamespace(text="{not valid json"))

    with pytest.raises(gemini_parser.GeminiInvalidResponseError):
        gemini_parser.parse_with_gemini(
            "कल सुबह 8 बजे दवाई दिलाना",
            settings=_settings(),
            reference=CONTROLLED_NOW,
            client_factory=lambda _s: client,
        )


def test_gemini_timeout_raises_timeout_error() -> None:
    def raise_timeout(_kw):
        raise httpx.ReadTimeout("timed out")

    client = _StubClient(raise_timeout)

    with pytest.raises(gemini_parser.GeminiTimeoutError):
        gemini_parser.parse_with_gemini(
            "कल सुबह 8 बजे दवाई दिलाना",
            settings=_settings(),
            reference=CONTROLLED_NOW,
            client_factory=lambda _s: client,
        )


def test_gemini_rate_limit_raises_rate_limit_error(caplog) -> None:
    def raise_rate_limit(_kw):
        raise genai_errors.ClientError(429, {"error": {"message": f"quota exceeded {FAKE_GEMINI_KEY}"}})

    client = _StubClient(raise_rate_limit)

    with caplog.at_level(logging.WARNING):
        with pytest.raises(gemini_parser.GeminiRateLimitError) as exc_info:
            gemini_parser.parse_with_gemini(
                "कल सुबह 8 बजे दवाई दिलाना",
                settings=_settings(),
                reference=CONTROLLED_NOW,
                client_factory=lambda _s: client,
            )

    assert FAKE_GEMINI_KEY not in str(exc_info.value)
    assert FAKE_GEMINI_KEY not in caplog.text


def test_missing_api_key_falls_back_safely_for_english_and_rejects_hindi(
    client: TestClient,
) -> None:
    app.dependency_overrides[get_settings] = lambda: _settings(api_key="", enabled=True)

    english = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow at 8 AM.",
            "reference_datetime": CONTROLLED_NOW.isoformat(),
        },
    )
    assert english.status_code == 200
    assert english.json()["actions"][0]["action_type"] == "reminder"

    hindi = client.post(
        "/api/v1/parse",
        json={
            "source_text": "कल सुबह 8 बजे मुझे दवाई लेने की याद दिलाना।",
            "reference_datetime": CONTROLLED_NOW.isoformat(),
        },
    )
    assert hindi.status_code == 503
    assert "GEMINI_API_KEY" in hindi.json()["detail"]


def test_gemini_failure_falls_back_to_deterministic_for_english_but_preserves_hindi_error(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.dependency_overrides[get_settings] = lambda: _settings()

    def failing_gemini(*_args, **_kwargs):
        raise gemini_parser.GeminiTimeoutError("Understanding timed out. Please try again.")

    monkeypatch.setattr(gemini_parser, "parse_with_gemini", failing_gemini)

    english = client.post(
        "/api/v1/parse",
        json={
            "source_text": "Remind me to take my medicine tomorrow at 8 AM.",
            "reference_datetime": CONTROLLED_NOW.isoformat(),
        },
    )
    assert english.status_code == 200
    assert english.json()["actions"][0]["payload"]["time"] == "08:00"

    hindi = client.post(
        "/api/v1/parse",
        json={
            "source_text": "कल सुबह 8 बजे मुझे दवाई लेने की याद दिलाना।",
            "reference_datetime": CONTROLLED_NOW.isoformat(),
        },
    )
    assert hindi.status_code == 503
    assert FAKE_GEMINI_KEY not in hindi.text


def test_parse_does_not_bypass_confirmation_or_execute(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.dependency_overrides[get_settings] = lambda: _settings()

    payload = {
        "understood": True,
        "summary": "1 action: reminder tomorrow at 8 AM.",
        "actions": [
            {
                "action_type": "reminder",
                "title": "दवाई लेना",
                "description": "दवाई लेना",
                "date": "2026-11-28",
                "time": "08:00",
                "missing_fields": [],
            }
        ],
        "clarifications": [],
    }
    stub = _StubClient(lambda _kw: SimpleNamespace(text=json.dumps(payload)))
    monkeypatch.setattr(gemini_parser, "_create_client", lambda _s: stub)

    parsed = client.post(
        "/api/v1/parse",
        json={
            "source_text": "कल सुबह 8 बजे दवाई लेने की याद दिलाना।",
            "reference_datetime": CONTROLLED_NOW.isoformat(),
        },
    )
    assert parsed.status_code == 200

    created = client.post("/api/v1/plans", json=parsed.json())
    assert created.status_code == 201
    plan_id = created.json()["id"]
    assert created.json()["status"] == "pending_confirmation"

    # Execution MUST fail before confirmation
    blocked = client.post(f"/api/v1/plans/{plan_id}/execute")
    assert blocked.status_code == 409

    # Confirmation unlocks execution dispatch, still awaiting client execution
    confirmed = client.post(f"/api/v1/plans/{plan_id}/confirm")
    assert confirmed.status_code == 200
    assert confirmed.json()["plan"]["status"] == "confirmed"

    executed = client.post(f"/api/v1/plans/{plan_id}/execute")
    assert executed.status_code == 200
    assert executed.json()["actions"][0]["status"] == "awaiting_device_execution"


def test_unsupported_instruction_from_gemini_raises_422(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    app.dependency_overrides[get_settings] = lambda: _settings()

    def raise_unsupported(*_args, **_kwargs):
        raise UnsupportedInstructionError("I could not identify a reminder, calendar event, or WhatsApp message.")

    monkeypatch.setattr(gemini_parser, "parse_with_gemini", raise_unsupported)

    response = client.post("/api/v1/parse", json={"source_text": "आज मौसम कैसा है?"})
    assert response.status_code == 422
