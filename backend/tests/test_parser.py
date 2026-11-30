"""Deterministic parser tests.

Every test injects a fixed reference datetime so results do not depend on the
machine's clock.
"""

from datetime import datetime

import pytest

from app.models.enums import ActionType
from app.services.parser import (
    KOLKATA,
    ParseError,
    UnsupportedInstructionError,
    _extract_date,
    parse_instruction,
)

REFERENCE = datetime(2026, 11, 27, 9, 0, tzinfo=KOLKATA)


def parse(text: str):
    return parse_instruction(text, REFERENCE)


# ---------------------------------------------------------------------------
# Single intent
# ---------------------------------------------------------------------------

def test_reminder_with_explicit_date_and_time() -> None:
    plan = parse("Remind me to take my medicine tomorrow at 8 AM.")

    assert len(plan.actions) == 1
    action = plan.actions[0]
    assert action.action_type == ActionType.REMINDER
    assert action.title == "Take medicine"
    assert action.payload == {
        "timezone": "Asia/Kolkata",
        "description": "Take medicine",
        "date": "2026-11-28",
        "time": "08:00",
    }
    assert action.missing_fields == []
    assert plan.clarifications == []


def test_reminder_missing_time() -> None:
    plan = parse("Remind me to take my medicine tomorrow.")

    action = plan.actions[0]
    assert action.missing_fields == ["time"]
    assert "time" not in action.payload
    assert any("What time" in question for question in plan.clarifications)


def test_calendar_with_explicit_date_and_time() -> None:
    plan = parse("Add my doctor's appointment tomorrow at 10 AM to my calendar.")

    action = plan.actions[0]
    assert action.action_type == ActionType.CALENDAR_EVENT
    assert action.title == "Doctor's appointment"
    assert action.payload == {
        "timezone": "Asia/Kolkata",
        "title": "Doctor's appointment",
        "date": "2026-11-28",
        "time": "10:00",
    }
    assert action.missing_fields == []


def test_whatsapp_with_recipient_and_body() -> None:
    plan = parse(
        "Prepare a WhatsApp message for Rahul saying I will meet him after "
        "the appointment."
    )

    action = plan.actions[0]
    assert action.action_type == ActionType.WHATSAPP_MESSAGE
    assert action.payload == {
        "recipient_name": "Rahul",
        "message_body": "I will meet him after the appointment",
    }
    assert action.missing_fields == []


def test_whatsapp_missing_recipient() -> None:
    plan = parse("Prepare a WhatsApp message saying I will be late.")

    action = plan.actions[0]
    assert action.missing_fields == ["recipient_name"]
    assert "recipient_name" not in action.payload
    assert action.payload["message_body"] == "I will be late"
    assert any("Who should I prepare" in question for question in plan.clarifications)


def test_whatsapp_missing_body() -> None:
    plan = parse("Prepare a WhatsApp message for Rahul.")

    action = plan.actions[0]
    assert action.missing_fields == ["message_body"]
    assert "message_body" not in action.payload
    assert action.payload["recipient_name"] == "Rahul"
    assert any(
        "What should the message to Rahul say?" in question
        for question in plan.clarifications
    )


# ---------------------------------------------------------------------------
# Multi intent
# ---------------------------------------------------------------------------

def test_representative_three_action_instruction() -> None:
    plan = parse(
        "Remind me to take my medicine tomorrow at 8 AM, add my doctor's "
        "appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp "
        "message for Rahul saying I will meet him after the appointment."
    )

    assert [action.action_type for action in plan.actions] == [
        ActionType.REMINDER,
        ActionType.CALENDAR_EVENT,
        ActionType.WHATSAPP_MESSAGE,
    ]
    assert plan.actions[0].payload["date"] == "2026-11-28"
    assert plan.actions[0].payload["time"] == "08:00"
    assert plan.actions[1].payload["date"] == "2026-11-28"
    assert plan.actions[1].payload["time"] == "10:00"
    assert plan.actions[2].payload["recipient_name"] == "Rahul"
    assert plan.actions[2].payload["message_body"] == (
        "I will meet him after the appointment"
    )
    assert plan.clarifications == []


def test_reminder_followed_by_calendar() -> None:
    plan = parse(
        "Remind me to call the doctor tomorrow at 6 PM and add my hospital "
        "visit to my calendar on December 2 at 11 AM."
    )

    assert [action.action_type for action in plan.actions] == [
        ActionType.REMINDER,
        ActionType.CALENDAR_EVENT,
    ]
    assert plan.actions[0].payload["time"] == "18:00"
    assert plan.actions[1].payload["date"] == "2026-12-02"
    assert plan.actions[1].payload["time"] == "11:00"


def test_calendar_followed_by_whatsapp() -> None:
    plan = parse(
        "Add my doctor's appointment tomorrow at 10 AM to my calendar and "
        "prepare a WhatsApp message for Rahul saying I will be late."
    )

    assert [action.action_type for action in plan.actions] == [
        ActionType.CALENDAR_EVENT,
        ActionType.WHATSAPP_MESSAGE,
    ]
    assert plan.actions[1].payload["message_body"] == "I will be late"


def test_message_body_containing_and() -> None:
    plan = parse(
        "Prepare a message for Rahul saying I will call him tomorrow and tell "
        "him about the appointment."
    )

    assert len(plan.actions) == 1
    assert plan.actions[0].payload["message_body"] == (
        "I will call him tomorrow and tell him about the appointment"
    )


def test_message_body_containing_comma() -> None:
    plan = parse(
        "Prepare a message for Rahul saying I will meet him tomorrow, and tell "
        "him about the appointment."
    )

    assert len(plan.actions) == 1
    assert plan.actions[0].payload["message_body"] == (
        "I will meet him tomorrow, and tell him about the appointment"
    )


def test_action_order_preserved() -> None:
    plan = parse(
        "Prepare a WhatsApp message for Rahul saying hello, remind me to take "
        "my medicine tomorrow at 8 AM, and add my doctor's appointment "
        "tomorrow at 10 AM to my calendar."
    )

    assert [action.action_type for action in plan.actions] == [
        ActionType.WHATSAPP_MESSAGE,
        ActionType.REMINDER,
        ActionType.CALENDAR_EVENT,
    ]
    assert plan.actions[0].payload["message_body"] == "hello"


# ---------------------------------------------------------------------------
# Dates and times
# ---------------------------------------------------------------------------

def test_today() -> None:
    plan = parse("Remind me to take my medicine today at 8 AM.")
    assert plan.actions[0].payload["date"] == "2026-11-27"


def test_tomorrow() -> None:
    plan = parse("Remind me to take my medicine tomorrow at 8 AM.")
    assert plan.actions[0].payload["date"] == "2026-11-28"


def test_day_after_tomorrow() -> None:
    plan = parse("Remind me to take my medicine day after tomorrow at 8 AM.")
    assert plan.actions[0].payload["date"] == "2026-11-29"


def test_weekday() -> None:
    plan = parse("Remind me to call the doctor on Monday at 9 AM.")
    assert plan.actions[0].payload["date"] == "2026-11-30"


def test_weekday_on_same_day_moves_to_next_week() -> None:
    monday = datetime(2026, 11, 30, 9, 0, tzinfo=KOLKATA)
    result = _extract_date("Monday", monday)
    assert result.value is not None
    assert result.value.isoformat() == "2026-12-07"


def test_explicit_month_day() -> None:
    plan = parse("Add my doctor's appointment on December 2 at 10 AM to my calendar.")
    assert plan.actions[0].payload["date"] == "2026-12-02"


def test_explicit_day_month() -> None:
    plan = parse("Add my doctor's appointment on 2 December at 10 AM to my calendar.")
    assert plan.actions[0].payload["date"] == "2026-12-02"


def test_12_hour_to_24_hour() -> None:
    morning = parse("Remind me to take my medicine tomorrow at 8 AM.")
    evening = parse("Remind me to take my medicine tomorrow at 8 PM.")
    assert morning.actions[0].payload["time"] == "08:00"
    assert evening.actions[0].payload["time"] == "20:00"


def test_24_hour_time() -> None:
    late = parse("Remind me to take my medicine tomorrow at 20:30.")
    early = parse("Remind me to take my medicine tomorrow at 08:30.")
    assert late.actions[0].payload["time"] == "20:30"
    assert early.actions[0].payload["time"] == "08:30"


def test_ambiguous_unqualified_time() -> None:
    plan = parse("Remind me to take my medicine tomorrow at 8.")

    action = plan.actions[0]
    assert action.missing_fields == ["time_period"]
    assert "time" not in action.payload
    assert "Did you mean 8 AM or 8 PM?" in plan.clarifications


def test_hinglish_time() -> None:
    morning = parse("Yaad dilana dawa lene ke liye kal subah 8 baje.")
    evening = parse("Yaad dilana dawa lene ke liye kal shaam 6 baje.")

    assert morning.actions[0].payload["date"] == "2026-11-28"
    assert morning.actions[0].payload["time"] == "08:00"
    assert evening.actions[0].payload["time"] == "18:00"


def test_ambiguous_hinglish_kal() -> None:
    ambiguous = _extract_date("kal", REFERENCE, future_context=False)
    assert ambiguous.value is None
    assert ambiguous.ambiguous is True
    assert ambiguous.clarification is not None
    assert "yesterday or tomorrow" in ambiguous.clarification

    future = _extract_date("kal subah", REFERENCE, future_context=True)
    assert future.value is not None
    assert future.value.isoformat() == "2026-11-28"


def test_hinglish_calendar() -> None:
    plan = parse("Calendar mein add karo: doctor appointment kal subah 10 baje.")

    action = plan.actions[0]
    assert action.action_type == ActionType.CALENDAR_EVENT
    assert action.payload["title"] == "Doctor appointment"
    assert action.payload["date"] == "2026-11-28"
    assert action.payload["time"] == "10:00"


def test_hinglish_whatsapp() -> None:
    plan = parse("WhatsApp par message bhejna Rahul ko ki main aa raha hoon.")

    action = plan.actions[0]
    assert action.action_type == ActionType.WHATSAPP_MESSAGE
    assert action.payload["recipient_name"] == "Rahul"
    assert action.payload["message_body"] == "main aa raha hoon"


def test_location_extraction() -> None:
    plan = parse("Schedule a meeting with Rahul at the clinic on Monday at 3 PM.")

    action = plan.actions[0]
    assert action.payload["title"] == "Meeting with Rahul"
    assert action.payload["location"] == "clinic"
    assert action.payload["date"] == "2026-11-30"
    assert action.payload["time"] == "15:00"


# ---------------------------------------------------------------------------
# Failure and ambiguity
# ---------------------------------------------------------------------------

def test_empty_input() -> None:
    with pytest.raises(ParseError):
        parse("")
    with pytest.raises(ParseError):
        parse("   ")


def test_unsupported_instruction() -> None:
    with pytest.raises(UnsupportedInstructionError):
        parse("What is the weather today?")


def test_unclear_intent() -> None:
    with pytest.raises(UnsupportedInstructionError):
        parse("Do something for me tomorrow.")


def test_partially_complete_multi_intent() -> None:
    plan = parse(
        "Remind me to take my medicine tomorrow at 8 AM and prepare a WhatsApp "
        "message for Rahul."
    )

    assert len(plan.actions) == 2
    assert plan.actions[0].missing_fields == []
    assert plan.actions[1].missing_fields == ["message_body"]
    assert any(
        "What should the message to Rahul say?" in question
        for question in plan.clarifications
    )


def test_no_fabricated_fields() -> None:
    reminder = parse("Remind me to take my medicine.")
    assert "date" not in reminder.actions[0].payload
    assert "time" not in reminder.actions[0].payload
    assert set(reminder.actions[0].missing_fields) == {"date", "time"}

    whatsapp = parse("Prepare a WhatsApp message for Rahul.")
    assert "message_body" not in whatsapp.actions[0].payload
    assert whatsapp.actions[0].missing_fields == ["message_body"]


def test_deterministic_output() -> None:
    text = "Remind me to take my medicine tomorrow at 8 AM."
    assert parse(text).model_dump() == parse(text).model_dump()


def test_source_text_preserved() -> None:
    text = "Remind me to take my medicine tomorrow at 8 AM."
    assert parse(text).source_text == text


def test_relative_minute_offset() -> None:
    plan = parse("Remind me to take my medicine in 1 minute.")
    action = plan.actions[0]
    assert action.payload["date"] == "2026-11-27"
    assert action.payload["time"] == "09:01"
    assert action.missing_fields == []
