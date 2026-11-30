"""Gemini multilingual instruction parser using the official google-genai SDK.

Converts natural-language instructions in Hindi (Devanagari), Hinglish,
English, or mixed Hindi-English into the existing validated ``PlanCreate``
contract. Gemini output is treated as untrusted input and strictly re-validated
with Pydantic before returning.
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel, Field, ValidationError

from app.core.config import Settings
from app.models.enums import ActionType
from app.schemas.plan import ActionCreate, PlanCreate
from app.services.parser import (
    DEFAULT_TIMEZONE,
    MAX_ACTIONS,
    MAX_CLARIFICATIONS,
    MAX_SOURCE_LENGTH,
    ParseError,
    UnsupportedInstructionError,
)

try:  # pragma: no cover - exercised on Windows without IANA tzdata
    from zoneinfo import ZoneInfo

    KOLKATA = ZoneInfo("Asia/Kolkata")
except Exception:  # pragma: no cover
    KOLKATA = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")

logger = logging.getLogger(__name__)

_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_24H_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


class GeminiParseError(Exception):
    """Base error raised when Gemini cannot complete parsing."""


class GeminiUnavailableError(GeminiParseError):
    """Raised when Gemini is unconfigured, unreachable, or rejected auth."""


class GeminiTimeoutError(GeminiParseError):
    """Raised when Gemini times out."""


class GeminiRateLimitError(GeminiParseError):
    """Raised when Gemini rate-limit or quota is hit."""


class GeminiInvalidResponseError(GeminiParseError):
    """Raised when Gemini returns malformed JSON or invalid schema."""


class _GeminiExtractedAction(BaseModel):
    action_type: Literal["reminder", "calendar_event", "whatsapp_message"]
    title: str = Field(
        description="Short, clear title for the action card (max 120 chars)."
    )
    description: str | None = Field(
        default=None,
        description="For reminder only: what to remind the user about.",
    )
    event_title: str | None = Field(
        default=None,
        description="For calendar_event only: concise event name.",
    )
    date: str | None = Field(
        default=None,
        description="ISO date YYYY-MM-DD in Asia/Kolkata if unambiguously known, else null.",
    )
    time: str | None = Field(
        default=None,
        description="24-hour HH:MM time if AM/PM or time-of-day is unambiguous, else null.",
    )
    location: str | None = Field(
        default=None,
        description="For calendar_event only: location if explicitly stated, else null.",
    )
    recipient_name: str | None = Field(
        default=None,
        description="For whatsapp_message only: recipient name if stated, else null.",
    )
    message_body: str | None = Field(
        default=None,
        description="For whatsapp_message only: message text preserving user's language and meaning.",
    )
    missing_fields: list[str] = Field(
        default_factory=list,
        description=(
            "List of missing or ambiguous fields among: description, title, "
            "date, time, time_period, recipient_name, message_body."
        ),
    )


class _GeminiPlanExtraction(BaseModel):
    understood: bool = Field(
        description="True if at least one reminder, calendar_event, or whatsapp_message was requested."
    )
    summary: str = Field(
        description="Concise 1-sentence summary of the extracted actions."
    )
    actions: list[_GeminiExtractedAction] = Field(default_factory=list)
    clarifications: list[str] = Field(
        default_factory=list,
        description="Friendly clarification questions for any missing or ambiguous details.",
    )


def _coerce_reference(reference: datetime | None) -> datetime:
    if reference is None:
        return datetime.now(KOLKATA)
    if reference.tzinfo is None:
        return reference.replace(tzinfo=KOLKATA)
    return reference.astimezone(KOLKATA)


def _build_system_instruction(ref_dt: datetime) -> str:
    weekday = ref_dt.strftime("%A")
    iso_date = ref_dt.date().isoformat()
    iso_time = ref_dt.strftime("%H:%M")

    return f"""You are EldenOS, an everyday task-understanding assistant for elderly users in India.
Current reference date/time: {iso_date} ({weekday}) {iso_time} in timezone {DEFAULT_TIMEZONE} (+05:30).

Your ONLY job is to extract structured actions from the user's natural instruction into JSON matching the schema.
You NEVER execute actions, schedule alarms, or send messages.

Supported action_type values (ONLY these three):
1. "reminder": user wants to be reminded about something.
   - Populate `description` (what to remind), `date` (YYYY-MM-DD), and `time` (24-hour HH:MM).
2. "calendar_event": user wants to add an appointment/meeting/event to their calendar.
   - Populate `event_title` (event name), `date` (YYYY-MM-DD), `time` (24-hour HH:MM), and `location` (only if explicitly mentioned).
3. "whatsapp_message": user wants to prepare/draft/send a WhatsApp message.
   - Populate `recipient_name` and `message_body`.

Multilingual & Date/Time Rules:
- Understand Hindi (Devanagari), Hinglish (Hindi in Latin script), English, and mixed sentences seamlessly.
- Resolve relative dates against {iso_date} ({weekday}) in {DEFAULT_TIMEZONE}:
  - Today / आज / Aaj -> {iso_date}
  - Tomorrow / कल / Kal -> {(ref_dt.date() + timedelta(days=1)).isoformat()}
  - Day after tomorrow / परसों / Parso -> {(ref_dt.date() + timedelta(days=2)).isoformat()}
  - Next Monday / Next week / weekday names -> compute the exact upcoming YYYY-MM-DD date.
  - Relative offsets like "in 1 minute", "after 5 minutes", "2 minute baad", "in 1 hour" -> add to {iso_date} {iso_time} in {DEFAULT_TIMEZONE} and set both `date` and `time`!
- Understand time cues like सुबह/Subah (AM), दोपहर (afternoon), शाम/Shaam/रात (PM), "8 baje", "10 AM", "18:00".
- NEVER guess ambiguous times! If the user says "8 baje" or "at 8" with NO morning/evening/AM/PM context:
  - Set `time` to null, include "time_period" in `missing_fields`, and add a clear clarification question (e.g., "Did you mean 8:00 AM or 8:00 PM?").
- NEVER invent recipient names, phone numbers, dates, times, locations, or message content.
- Preserve the user's original meaning and wording in `message_body` and `description` — do NOT unnecessarily translate Hindi/Hinglish message bodies into English.
- If the input is unrelated to reminders, calendar events, or WhatsApp messages (e.g. a general trivia question), set `understood: false` and `actions: []`.
"""


def _valid_iso_date(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    if not _ISO_DATE_RE.match(cleaned):
        return None
    try:
        date.fromisoformat(cleaned)
    except ValueError:
        return None
    return cleaned


def _valid_time_24h(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    if not _TIME_24H_RE.match(cleaned):
        return None
    return cleaned


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        cleaned = item.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    return result


def _normalize_action(
    raw: _GeminiExtractedAction,
) -> tuple[ActionCreate, list[str]]:
    missing: list[str] = [
        f.strip() for f in raw.missing_fields if f and f.strip()
    ]
    clarifications: list[str] = []

    if raw.action_type == "reminder":
        description = (raw.description or raw.title or "").strip()
        iso_date = _valid_iso_date(raw.date)
        time_24 = (
            None
            if "time_period" in missing
            else _valid_time_24h(raw.time)
        )
        payload: dict[str, Any] = {"timezone": DEFAULT_TIMEZONE}

        if description:
            payload["description"] = description
        else:
            missing.append("description")
            clarifications.append("What should I remind you about?")

        if iso_date:
            payload["date"] = iso_date
        else:
            missing.append("date")
            clarifications.append("Which date should I set this reminder for?")

        if time_24:
            payload["time"] = time_24
        elif "time_period" in missing:
            clarifications.append("Did you mean morning (AM) or evening (PM)?")
        else:
            missing.append("time")
            clarifications.append("What time should I set this reminder for?")

        title = (raw.title or description or "Reminder").strip()[:255]
        return (
            ActionCreate(
                action_type=ActionType.REMINDER,
                title=title,
                payload=payload,
                missing_fields=_dedupe(missing)[:20],
            ),
            clarifications,
        )

    if raw.action_type == "calendar_event":
        event_title = (raw.event_title or raw.title or "").strip()
        iso_date = _valid_iso_date(raw.date)
        time_24 = (
            None
            if "time_period" in missing
            else _valid_time_24h(raw.time)
        )
        location = raw.location.strip() if raw.location and raw.location.strip() else None
        payload = {"timezone": DEFAULT_TIMEZONE}

        if event_title:
            payload["title"] = event_title
        else:
            missing.append("title")
            clarifications.append("What should I call this calendar event?")

        if iso_date:
            payload["date"] = iso_date
        else:
            missing.append("date")
            clarifications.append("Which date is this calendar event on?")

        if time_24:
            payload["time"] = time_24
        elif "time_period" in missing:
            clarifications.append("Did you mean morning (AM) or evening (PM)?")
        else:
            missing.append("time")
            clarifications.append("What time is this calendar event?")

        if location:
            payload["location"] = location

        title = (event_title or raw.title or "Calendar event").strip()[:255]
        return (
            ActionCreate(
                action_type=ActionType.CALENDAR_EVENT,
                title=title,
                payload=payload,
                missing_fields=_dedupe(missing)[:20],
            ),
            clarifications,
        )

    # whatsapp_message
    recipient = (
        raw.recipient_name.strip()
        if raw.recipient_name and raw.recipient_name.strip()
        else None
    )
    body = (
        raw.message_body.strip()
        if raw.message_body and raw.message_body.strip()
        else None
    )
    payload = {}

    if recipient:
        payload["recipient_name"] = recipient
    else:
        missing.append("recipient_name")
        clarifications.append("Who should I prepare the WhatsApp message for?")

    if body:
        payload["message_body"] = body
    else:
        missing.append("message_body")
        clarifications.append(
            f"What should the WhatsApp message to {recipient} say?"
            if recipient
            else "What should the WhatsApp message say?"
        )

    title = (
        f"Message {recipient}"
        if recipient
        else (raw.title.strip() if raw.title and raw.title.strip() else "WhatsApp message")
    )[:255]
    return (
        ActionCreate(
            action_type=ActionType.WHATSAPP_MESSAGE,
            title=title,
            payload=payload,
            missing_fields=_dedupe(missing)[:20],
        ),
        clarifications,
    )


def _create_client(settings: Settings) -> genai.Client:
    timeout_ms = max(1000, int(settings.gemini_timeout_seconds * 1000))
    return genai.Client(
        api_key=settings.gemini_api_key.strip(),
        http_options=types.HttpOptions(timeout=timeout_ms),
    )


def contains_devanagari(text: str) -> bool:
    return bool(_DEVANAGARI_RE.search(text))


def parse_with_gemini(
    source_text: str,
    settings: Settings,
    reference: datetime | None = None,
    client_factory: Any = None,
) -> PlanCreate:
    """Parse natural-language text via Gemini structured output and validate with Pydantic."""
    original = source_text.strip()
    if not original:
        raise ParseError("Instruction must not be empty.")
    if len(original) > MAX_SOURCE_LENGTH:
        raise ParseError(
            f"Instruction must be at most {MAX_SOURCE_LENGTH} characters."
        )
    if not settings.gemini_configured:
        raise GeminiUnavailableError("Gemini API key is not configured.")

    ref_dt = _coerce_reference(reference)
    system_instruction = _build_system_instruction(ref_dt)
    client = (
        client_factory(settings)
        if client_factory is not None
        else _create_client(settings)
    )

    try:
        response = client.models.generate_content(
            model=settings.gemini_model.strip() or "gemini-2.5-flash",
            contents=original,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=_GeminiPlanExtraction,
                temperature=0.1,
            ),
        )
    except httpx.TimeoutException as exc:
        logger.warning("Gemini request timed out.")
        raise GeminiTimeoutError("Understanding timed out. Please try again.") from exc
    except TimeoutError as exc:
        logger.warning("Gemini request timed out.")
        raise GeminiTimeoutError("Understanding timed out. Please try again.") from exc
    except genai_errors.ClientError as exc:
        code = getattr(exc, "code", None)
        msg_lower = str(exc).lower()
        if code == 429 or "resource_exhausted" in msg_lower or "quota" in msg_lower:
            logger.warning("Gemini rate limit or quota reached (status=%s).", code)
            raise GeminiRateLimitError(
                "AI understanding is temporarily busy. Please wait a moment and try again."
            ) from exc
        if code in (401, 403):
            logger.warning("Gemini rejected server credentials (status=%s).", code)
            raise GeminiUnavailableError(
                "AI understanding is unavailable due to server configuration."
            ) from exc
        logger.warning("Gemini client error (status=%s).", code)
        raise GeminiUnavailableError(
            "AI understanding could not process that request right now."
        ) from exc
    except genai_errors.ServerError as exc:
        logger.warning("Gemini server error.")
        raise GeminiUnavailableError(
            "AI understanding is temporarily unavailable. Please try again."
        ) from exc
    except genai_errors.APIError as exc:
        logger.warning("Gemini API error.")
        raise GeminiUnavailableError(
            "AI understanding is temporarily unavailable. Please try again."
        ) from exc
    except (httpx.HTTPError, OSError) as exc:
        logger.warning("Network error reaching Gemini.")
        raise GeminiUnavailableError(
            "Could not reach the AI understanding service. Please try again."
        ) from exc

    raw_text = getattr(response, "text", None)
    if not isinstance(raw_text, str) or not raw_text.strip():
        raise GeminiInvalidResponseError(
            "AI understanding returned an empty response."
        )

    try:
        extracted = _GeminiPlanExtraction.model_validate_json(raw_text)
    except ValidationError as exc:
        logger.warning("Gemini output failed schema validation.")
        raise GeminiInvalidResponseError(
            "AI understanding returned an invalid plan structure."
        ) from exc

    if not extracted.understood or not extracted.actions:
        raise UnsupportedInstructionError(
            "I could not identify a reminder, calendar event, or WhatsApp message "
            "in that instruction."
        )

    if len(extracted.actions) > MAX_ACTIONS:
        raise ParseError(
            f"An instruction can contain at most {MAX_ACTIONS} actions."
        )

    actions: list[ActionCreate] = []
    fallback_clarifications: list[str] = []
    for item in extracted.actions:
        action, item_questions = _normalize_action(item)
        actions.append(action)
        fallback_clarifications.extend(item_questions)

    combined_clarifications = _dedupe(
        list(extracted.clarifications) + fallback_clarifications
    )[:MAX_CLARIFICATIONS]

    summary = (extracted.summary or "").strip()
    if not summary:
        summary = f"{len(actions)} action(s) extracted."

    try:
        return PlanCreate(
            source_text=original,
            summary=summary[:1000],
            actions=actions,
            clarifications=combined_clarifications,
        )
    except ValidationError as exc:
        raise GeminiInvalidResponseError(
            "AI understanding returned invalid plan fields."
        ) from exc
