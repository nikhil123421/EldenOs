"""Deterministic, rule-based instruction parser.

Converts a natural-language instruction into the existing ``PlanCreate``
contract. The parser is intentionally dependency-free: standard library only,
no network access, no LLM and no external NLP packages.

Design rules
------------
- Prefer a clarification over an unsupported guess.
- Never invent names, dates, times, message bodies or locations.
- Preserve the original instruction in ``source_text``.
- Preserve the order of detected actions.
- Keep independently understood actions when another action is ambiguous.
- Identical input and reference datetime produce identical output.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any, Iterable

from app.models.enums import ActionType
from app.schemas.plan import ActionCreate, PlanCreate

try:  # pragma: no cover - exercised on Windows without the IANA database
    from zoneinfo import ZoneInfo

    KOLKATA = ZoneInfo("Asia/Kolkata")
except Exception:  # pragma: no cover
    # India has used a fixed +05:30 offset since 1945 and has no DST.
    KOLKATA = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")

DEFAULT_TIMEZONE = "Asia/Kolkata"
MAX_SOURCE_LENGTH = 4000
MAX_ACTIONS = 20
MAX_CLARIFICATIONS = 20


class ParseError(ValueError):
    """Base class for parser errors."""


class UnsupportedInstructionError(ParseError):
    """Raised when no supported action can be identified."""


# ---------------------------------------------------------------------------
# Text normalisation and segmentation
# ---------------------------------------------------------------------------

_BOUNDARY_RE = re.compile(
    r"(?:^|[,;.!?]|\b(?:and|also|then|plus|aur)\b)",
    re.IGNORECASE,
)

_LEADING_CONNECTORS = re.compile(r"^(?:and|also|then|plus|aur)\b[\s,]*", re.IGNORECASE)
_TRAILING_CONNECTORS = re.compile(r"[\s,;]*(?:and|also|then|plus|aur)\s*$", re.IGNORECASE)

_REMINDER_CUE = re.compile(
    r"\b(?:remind|reminder|yaad\s+dila(?:na|o)?)\b",
    re.IGNORECASE,
)

_CALENDAR_STRONG = re.compile(
    r"\b(?:calendar|schedule)\b"
    r"|\b(?:add|put|create|set\s+up)\b[^,.;!?]*\b(?:appointment|meeting|visit|event)\b",
    re.IGNORECASE,
)

_WHATSAPP_STRONG = re.compile(
    r"\b(?:whatsapp|message|text|bhej(?:na|o)?)\b"
    r"|\b(?:prepare|draft|send)\b[^,.;!?]*\b(?:message|whatsapp|text)\b",
    re.IGNORECASE,
)

_CALENDAR_NOUN_START = re.compile(
    r"^\s*(?:my\s+|the\s+|a\s+|an\s+)?(?:appointment|meeting|visit|event)\b",
    re.IGNORECASE,
)


def _normalize_text(text: str) -> str:
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def _detect_intent(clause: str) -> ActionType | None:
    """Classify a clause by its strongest intent cue.

    Reminder cues win over calendar/WhatsApp words so that
    "remind me about my appointment" stays a reminder.
    """
    if _REMINDER_CUE.search(clause):
        return ActionType.REMINDER
    if _CALENDAR_STRONG.search(clause):
        return ActionType.CALENDAR_EVENT
    if _WHATSAPP_STRONG.search(clause):
        return ActionType.WHATSAPP_MESSAGE
    if _CALENDAR_NOUN_START.match(clause):
        return ActionType.CALENDAR_EVENT
    return None


def _strip_leading_connectors(text: str) -> str:
    previous = None
    while previous != text:
        previous = text
        text = _LEADING_CONNECTORS.sub("", text).strip()
    return text


def _strip_trailing_connectors(text: str) -> str:
    previous = None
    while previous != text:
        previous = text
        text = _TRAILING_CONNECTORS.sub("", text).strip()
    return text


def _split_segments(text: str) -> list[str]:
    """Split at clause boundaries only when the next clause starts a new intent.

    This deliberately does not split at every comma or "and": a message body
    such as "I will call him tomorrow and tell him about the appointment" stays
    one WhatsApp action.
    """
    boundaries = list(_BOUNDARY_RE.finditer(text))
    if not boundaries:
        return [text]

    starts: list[int] = []
    for index, match in enumerate(boundaries):
        clause_start = match.end()
        clause_end = (
            boundaries[index + 1].start() if index + 1 < len(boundaries) else len(text)
        )
        clause = text[clause_start:clause_end].strip()
        if clause and _detect_intent(clause) is not None:
            starts.append(clause_start)

    if not starts:
        return [text]

    if starts[0] != 0:
        starts.insert(0, 0)

    segments: list[str] = []
    for index, start in enumerate(starts):
        end = starts[index + 1] if index + 1 < len(starts) else len(text)
        segment = text[start:end].strip(" ,;.!?")
        segment = _strip_leading_connectors(segment)
        segment = _strip_trailing_connectors(segment)
        if segment:
            segments.append(segment)
    return segments


# ---------------------------------------------------------------------------
# Date extraction
# ---------------------------------------------------------------------------

_MONTHS = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_MONTH_PATTERN = (
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|"
    r"jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|"
    r"oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
)

_DATE_MONTH_DAY = re.compile(
    rf"\b({_MONTH_PATTERN})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s*(\d{{4}}))?\b",
    re.IGNORECASE,
)

_DATE_DAY_MONTH = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+({_MONTH_PATTERN})\.?(?:,?\s*(\d{{4}}))?\b",
    re.IGNORECASE,
)

_DATE_NUMERIC = re.compile(r"\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b")

_RELATIVE_DATE = re.compile(
    r"\b(day\s+after\s+tomorrow|today|tomorrow|aaj|kal|parso)\b",
    re.IGNORECASE,
)

_WEEKDAYS = {
    "monday": 0,
    "mon": 0,
    "somvar": 0,
    "somwar": 0,
    "tuesday": 1,
    "tue": 1,
    "tues": 1,
    "mangalvar": 1,
    "mangalwar": 1,
    "wednesday": 2,
    "wed": 2,
    "budhvar": 2,
    "budhwar": 2,
    "thursday": 3,
    "thu": 3,
    "thurs": 3,
    "guruvar": 3,
    "guruwar": 3,
    "friday": 4,
    "fri": 4,
    "shukravar": 4,
    "shukrawar": 4,
    "saturday": 5,
    "sat": 5,
    "shanivar": 5,
    "shaniwar": 5,
    "sunday": 6,
    "sun": 6,
    "ravivar": 6,
    "raviwar": 6,
}

_WEEKDAY = re.compile(
    r"\b(" + "|".join(sorted(_WEEKDAYS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class DateResult:
    value: date | None
    matched_text: str | None = None
    ambiguous: bool = False
    clarification: str | None = None


def _resolve_explicit_date(
    year: int | None,
    month: int,
    day: int,
    reference: date,
) -> date | None:
    """Resolve a month/day pair.

    Without a year, the date is interpreted in the reference year when it is
    today or later, otherwise in the following year. This rule is documented
    in the README so it is deterministic rather than arbitrary.
    """
    try:
        if year is not None:
            return date(year, month, day)
        candidate = date(reference.year, month, day)
        if candidate < reference:
            candidate = date(reference.year + 1, month, day)
        return candidate
    except ValueError:
        return None


def _extract_date(
    text: str,
    reference: datetime,
    future_context: bool = True,
) -> DateResult:
    """Extract the first supported date expression from ``text``.

    ``future_context`` controls the Hinglish word ``kal``. Reminders and
    calendar events are future-oriented, so ``kal`` means tomorrow there. When
    the context is not clearly future, the parser asks instead of guessing.
    """
    match = _DATE_MONTH_DAY.search(text)
    if match:
        month = _MONTHS[match.group(1).lower()]
        day = int(match.group(2))
        year = int(match.group(3)) if match.group(3) else None
        value = _resolve_explicit_date(year, month, day, reference.date())
        if value:
            return DateResult(value=value, matched_text=match.group(0))
        return DateResult(
            value=None,
            matched_text=match.group(0),
            ambiguous=True,
            clarification=f'"{match.group(0)}" is not a valid date. Which date did you mean?',
        )

    match = _DATE_DAY_MONTH.search(text)
    if match:
        day = int(match.group(1))
        month = _MONTHS[match.group(2).lower()]
        year = int(match.group(3)) if match.group(3) else None
        value = _resolve_explicit_date(year, month, day, reference.date())
        if value:
            return DateResult(value=value, matched_text=match.group(0))
        return DateResult(
            value=None,
            matched_text=match.group(0),
            ambiguous=True,
            clarification=f'"{match.group(0)}" is not a valid date. Which date did you mean?',
        )

    match = _DATE_NUMERIC.search(text)
    if match:
        day = int(match.group(1))
        month = int(match.group(2))
        year = int(match.group(3)) if match.group(3) else None
        if year is not None and year < 100:
            year += 2000
        value = _resolve_explicit_date(year, month, day, reference.date())
        if value:
            return DateResult(value=value, matched_text=match.group(0))
        return DateResult(
            value=None,
            matched_text=match.group(0),
            ambiguous=True,
            clarification=f'"{match.group(0)}" is not a valid date. Which date did you mean?',
        )

    match = _RELATIVE_DATE.search(text)
    if match:
        token = re.sub(r"\s+", " ", match.group(1).lower())
        if token in {"today", "aaj"}:
            return DateResult(value=reference.date(), matched_text=match.group(0))
        if token == "tomorrow":
            return DateResult(
                value=reference.date() + timedelta(days=1),
                matched_text=match.group(0),
            )
        if token in {"day after tomorrow", "parso"}:
            return DateResult(
                value=reference.date() + timedelta(days=2),
                matched_text=match.group(0),
            )
        if token == "kal":
            if future_context:
                return DateResult(
                    value=reference.date() + timedelta(days=1),
                    matched_text=match.group(0),
                )
            return DateResult(
                value=None,
                matched_text=match.group(0),
                ambiguous=True,
                clarification='Did you mean yesterday or tomorrow by "kal"?',
            )

    match = _WEEKDAY.search(text)
    if match:
        weekday = _WEEKDAYS[match.group(1).lower()]
        days_ahead = (weekday - reference.weekday()) % 7
        if days_ahead == 0:
            # A bare weekday always means the next occurrence strictly after
            # the reference date. Documented in the README.
            days_ahead = 7
        return DateResult(
            value=reference.date() + timedelta(days=days_ahead),
            matched_text=match.group(0),
        )

    return DateResult(value=None)


# ---------------------------------------------------------------------------
# Time extraction
# ---------------------------------------------------------------------------

_TIME_12H = re.compile(
    r"\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])",
    re.IGNORECASE,
)
_TIME_24H = re.compile(r"\b([01]\d|2[0-3]):([0-5]\d)\b")
_TIME_PERIOD = re.compile(
    r"\b(\d{1,2})(?::([0-5]\d))?\s*(?:in\s+the\s+|at\s+)?"
    r"(morning|afternoon|evening|night)\b",
    re.IGNORECASE,
)
_TIME_BAJE_AFTER = re.compile(
    r"\b(\d{1,2})(?::([0-5]\d))?\s*baje\s*"
    r"(subah|shaam|sham|raat|dopahar|morning|evening|night|afternoon)?\b",
    re.IGNORECASE,
)
_TIME_BAJE_BEFORE = re.compile(
    r"\b(subah|shaam|sham|raat|dopahar)\s+(\d{1,2})(?::([0-5]\d))?\s*baje\b",
    re.IGNORECASE,
)
_TIME_AT = re.compile(r"\bat\s+(\d{1,2})(?::([0-5]\d))?\b", re.IGNORECASE)
_TIME_OCLOCK = re.compile(r"\b(\d{1,2})(?::([0-5]\d))?\s*o'?clock\b", re.IGNORECASE)
_TIME_NOON = re.compile(r"\b(noon|midnight)\b", re.IGNORECASE)

_PERIOD_TO_AMPM = {
    "morning": "am",
    "subah": "am",
    "afternoon": "pm",
    "dopahar": "pm",
    "evening": "pm",
    "shaam": "pm",
    "sham": "pm",
    "night": "pm",
    "raat": "pm",
}


@dataclass(frozen=True)
class TimeResult:
    value: str | None
    matched_text: str | None = None
    ambiguous: bool = False
    hour: int | None = None
    clarification: str | None = None


def _format_time(hour: int, minute: int, period: str | None) -> str | None:
    if minute < 0 or minute > 59:
        return None
    if period == "am":
        if hour < 1 or hour > 12:
            return None
        hour = 0 if hour == 12 else hour
    elif period == "pm":
        if hour < 1 or hour > 12:
            return None
        hour = 12 if hour == 12 else hour + 12
    else:
        if hour < 0 or hour > 23:
            return None
    return f"{hour:02d}:{minute:02d}"


def _ambiguous_time(hour: int, minute: int, matched_text: str) -> TimeResult:
    display = f"{hour}:{minute:02d}" if minute else str(hour)
    return TimeResult(
        value=None,
        matched_text=matched_text,
        ambiguous=True,
        hour=hour,
        clarification=f"Did you mean {display} AM or {display} PM?",
    )


def _extract_time(text: str) -> TimeResult:
    match = _TIME_12H.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        period = "am" if match.group(3).lower().startswith("a") else "pm"
        value = _format_time(hour, minute, period)
        if value:
            return TimeResult(value=value, matched_text=match.group(0))
        return TimeResult(
            value=None,
            matched_text=match.group(0),
            ambiguous=True,
            clarification="That time is not valid. What time did you mean?",
        )

    match = _TIME_24H.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2))
        return TimeResult(value=f"{hour:02d}:{minute:02d}", matched_text=match.group(0))

    match = _TIME_PERIOD.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        period = _PERIOD_TO_AMPM.get(match.group(3).lower())
        value = _format_time(hour, minute, period)
        if value:
            return TimeResult(value=value, matched_text=match.group(0))
        return TimeResult(
            value=None,
            matched_text=match.group(0),
            ambiguous=True,
            clarification="That time is not valid. What time did you mean?",
        )

    match = _TIME_BAJE_BEFORE.search(text)
    if match:
        period_word = match.group(1)
        hour = int(match.group(2))
        minute = int(match.group(3) or 0)
        period = _PERIOD_TO_AMPM.get(period_word.lower())
        value = _format_time(hour, minute, period)
        if value:
            return TimeResult(value=value, matched_text=match.group(0))
        return _ambiguous_time(hour, minute, match.group(0))

    match = _TIME_BAJE_AFTER.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        period_word = match.group(3)
        if period_word:
            period = _PERIOD_TO_AMPM.get(period_word.lower())
            value = _format_time(hour, minute, period)
            if value:
                return TimeResult(value=value, matched_text=match.group(0))
        return _ambiguous_time(hour, minute, match.group(0))

    match = _TIME_AT.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        if hour > 12:
            value = _format_time(hour, minute, None)
            if value:
                return TimeResult(value=value, matched_text=match.group(0))
        return _ambiguous_time(hour, minute, match.group(0))

    match = _TIME_OCLOCK.search(text)
    if match:
        hour = int(match.group(1))
        minute = int(match.group(2) or 0)
        return _ambiguous_time(hour, minute, match.group(0))

    match = _TIME_NOON.search(text)
    if match:
        token = match.group(1).lower()
        value = "12:00" if token == "noon" else "00:00"
        return TimeResult(value=value, matched_text=match.group(0))

    return TimeResult(value=None)


# ---------------------------------------------------------------------------
# Shared cleaning helpers
# ---------------------------------------------------------------------------

def _remove_spans(text: str, spans: Iterable[str | None]) -> str:
    result = text
    for span in spans:
        if span:
            result = re.sub(re.escape(span), " ", result, count=1, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", result).strip()


_RELATIVE_OFFSET_RE = re.compile(
    r"\b(?:(?:in|after)\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)|(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\s*(?:baad|mein))\b",
    re.IGNORECASE,
)


def _extract_relative_offset(
    text: str, reference: datetime
) -> tuple[date | None, str | None, str | None]:
    match = _RELATIVE_OFFSET_RE.search(text)
    if not match:
        return None, None, None
    amount = int(match.group(1) or match.group(3))
    unit = (match.group(2) or match.group(4)).lower()
    if amount <= 0:
        return None, None, None
    delta = timedelta(hours=amount) if unit.startswith("h") else timedelta(minutes=amount)
    target = reference + delta
    return target.date(), target.strftime("%H:%M"), match.group(0)


def _clean_description(text: str) -> str:
    text = text.strip(" ,;.!?:-")
    text = re.sub(r"^(?:to|that|about)\s+", "", text, flags=re.IGNORECASE)
    text = re.sub(r"^(?:my|the|a|an)\s+", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\bmy\s+", "", text, flags=re.IGNORECASE)
    text = re.sub(
        r"\s+(?:ke\s+liye|karo|karna|karne|please)\s*$",
        "",
        text,
        flags=re.IGNORECASE,
    )
    text = _strip_trailing_connectors(text)
    previous = None
    while previous != text:
        previous = text
        text = re.sub(
            r"\s+(?:at|on|for|in|to|by)\s*$",
            "",
            text,
            flags=re.IGNORECASE,
        ).strip()
    text = re.sub(r"\s+", " ", text).strip(" ,;.!?:-")
    if not text:
        return ""
    return text[0].upper() + text[1:]


def _clean_title(text: str) -> str:
    text = _clean_description(text)
    text = re.sub(r"\s+(?:on|at|for|in|to)\s*$", "", text, flags=re.IGNORECASE)
    return text.strip(" ,;.!?:-")


def _truncate(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 3].rstrip() + "..."


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result


# ---------------------------------------------------------------------------
# Reminder parsing
# ---------------------------------------------------------------------------

_REMINDER_PREFIX = re.compile(
    r"^\s*(?:please\s+)?(?:"
    r"remind\s+me\s+(?:to|about|that)\s+"
    r"|remind\s+me\s+"
    r"|remind\s+(?:to|about)\s+"
    r"|remind\s+"
    r"|set\s+(?:a\s+)?reminder\s+(?:to|about|for)\s+"
    r"|set\s+(?:a\s+)?reminder\s+"
    r"|reminder\s+(?:to|about|for)\s+"
    r"|reminder\s*[:\-]\s*"
    r"|yaad\s+dila(?:na|o)?\s+"
    r")",
    re.IGNORECASE,
)


def _strip_reminder_cue(text: str) -> str:
    return _REMINDER_PREFIX.sub("", text, count=1).strip()


def _parse_reminder(
    segment: str,
    reference: datetime,
) -> tuple[ActionCreate, list[str]]:
    working = _strip_reminder_cue(segment)
    rel_date, rel_time, rel_span = _extract_relative_offset(working, reference)
    date_result = (
        DateResult(value=rel_date, matched_text=rel_span)
        if rel_date is not None
        else _extract_date(working, reference, future_context=True)
    )
    time_result = (
        TimeResult(value=rel_time, matched_text=rel_span)
        if rel_time is not None
        else _extract_time(working)
    )
    working = _remove_spans(
        working,
        [rel_span, date_result.matched_text, time_result.matched_text],
    )
    description = _clean_description(working)

    missing: list[str] = []
    clarifications: list[str] = []
    payload: dict[str, Any] = {"timezone": DEFAULT_TIMEZONE}

    if description:
        payload["description"] = description
    else:
        missing.append("description")
        clarifications.append("What should I remind you about?")

    if date_result.value:
        payload["date"] = date_result.value.isoformat()
    else:
        missing.append("date")
        if date_result.clarification:
            clarifications.append(date_result.clarification)
        elif description:
            clarifications.append(f'When should I remind you about "{description}"?')
        else:
            clarifications.append("When should I remind you?")

    if time_result.value:
        payload["time"] = time_result.value
    elif time_result.ambiguous:
        missing.append("time_period")
        clarifications.append(time_result.clarification or "Did you mean AM or PM?")
    else:
        missing.append("time")
        if description:
            clarifications.append(f'What time should I remind you about "{description}"?')
        else:
            clarifications.append("What time should I remind you?")

    title = _truncate(description or "Reminder", 255)
    return (
        ActionCreate(
            action_type=ActionType.REMINDER,
            title=title,
            payload=payload,
            missing_fields=missing,
        ),
        clarifications,
    )


# ---------------------------------------------------------------------------
# Calendar parsing
# ---------------------------------------------------------------------------

_CALENDAR_PREFIX = re.compile(
    r"^\s*(?:please\s+)?(?:"
    r"add\s+"
    r"|put\s+"
    r"|create\s+"
    r"|schedule\s+"
    r"|set\s+up\s+"
    r"|calendar\s+(?:mein|me)\s+(?:add\s+)?(?:karo|karna|kar\s+do)?\s*"
    r")",
    re.IGNORECASE,
)

_CALENDAR_PHRASE = re.compile(
    r"\b(?:to|in|on)\s+(?:my|the)\s+calendar\b",
    re.IGNORECASE,
)

_LOCATION_RE = re.compile(
    r"\bat\s+(?:the\s+)?"
    r"([A-Za-z][A-Za-z0-9&'\-]*"
    r"(?:\s+(?!(?:on|at|for|in|by|tomorrow|today|next|this)\b)"
    r"[A-Za-z][A-Za-z0-9&'\-]*){0,3})"
    r"(?=\s+(?:on|at|for|in|by|tomorrow|today|next|this)\b|[,.;!?]|$)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class LocationResult:
    value: str | None
    matched_text: str | None = None


def _strip_calendar_cue(text: str) -> str:
    text = _CALENDAR_PREFIX.sub("", text, count=1)
    text = _CALENDAR_PHRASE.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip(" ,;.:-")


def _extract_location(text: str) -> LocationResult:
    for match in _LOCATION_RE.finditer(text):
        candidate = match.group(1).strip(" ,;.!?:-")
        lowered = candidate.lower()
        if not candidate or "calendar" in lowered:
            continue
        if re.fullmatch(r"\d{1,2}(?::\d{2})?", candidate):
            continue
        return LocationResult(value=candidate, matched_text=match.group(0))
    return LocationResult(value=None)


def _parse_calendar(
    segment: str,
    reference: datetime,
) -> tuple[ActionCreate, list[str]]:
    working = _strip_calendar_cue(segment)
    rel_date, rel_time, rel_span = _extract_relative_offset(working, reference)
    date_result = (
        DateResult(value=rel_date, matched_text=rel_span)
        if rel_date is not None
        else _extract_date(working, reference, future_context=True)
    )
    time_result = (
        TimeResult(value=rel_time, matched_text=rel_span)
        if rel_time is not None
        else _extract_time(working)
    )
    location = _extract_location(working)
    working = _remove_spans(
        working,
        [rel_span, date_result.matched_text, time_result.matched_text, location.matched_text],
    )
    title = _clean_title(working)

    missing: list[str] = []
    clarifications: list[str] = []
    payload: dict[str, Any] = {"timezone": DEFAULT_TIMEZONE}

    if title:
        payload["title"] = title
    else:
        missing.append("title")
        clarifications.append("What should I call this calendar event?")

    if date_result.value:
        payload["date"] = date_result.value.isoformat()
    else:
        missing.append("date")
        if date_result.clarification:
            clarifications.append(date_result.clarification)
        elif title:
            clarifications.append(f'When is "{title}"?')
        else:
            clarifications.append("When is this calendar event?")

    if time_result.value:
        payload["time"] = time_result.value
    elif time_result.ambiguous:
        missing.append("time_period")
        clarifications.append(time_result.clarification or "Did you mean AM or PM?")
    else:
        missing.append("time")
        if title:
            clarifications.append(f'What time is "{title}"?')
        else:
            clarifications.append("What time is this calendar event?")

    if location.value:
        payload["location"] = location.value

    return (
        ActionCreate(
            action_type=ActionType.CALENDAR_EVENT,
            title=_truncate(title or "Calendar event", 255),
            payload=payload,
            missing_fields=missing,
        ),
        clarifications,
    )


# ---------------------------------------------------------------------------
# WhatsApp parsing
# ---------------------------------------------------------------------------

_WHATSAPP_PREFIX = re.compile(
    r"^\s*(?:please\s+)?(?:"
    r"prepare\s+(?:a|an)?\s*(?:whatsapp\s+)?message\s+"
    r"|draft\s+(?:a|an)?\s*(?:whatsapp\s+)?message\s+"
    r"|send\s+(?:a|an)?\s*(?:whatsapp\s+)?message\s+"
    r"|whatsapp\s+(?:par|pe)\s+message\s+bhej(?:na|o)?\s+"
    r"|whatsapp\s+message\s+"
    r"|whatsapp\s+"
    r"|message\s+bhej(?:na|o)?\s+"
    r"|message\s+"
    r"|text\s+"
    r")",
    re.IGNORECASE,
)

_BODY_MARKERS = re.compile(
    r"\b(?:"
    r"saying"
    r"|telling(?:\s+(?:him|her|them))?"
    r"|tell(?:ing)?\s+(?:him|her|them)\s+that"
    r"|tell(?:ing)?\s+(?:him|her|them)"
    r"|that"
    r"|ki"
    r")\b\s*",
    re.IGNORECASE,
)

_NAME_STOPWORDS = {
    "the",
    "a",
    "an",
    "my",
    "our",
    "your",
    "his",
    "her",
    "their",
    "this",
    "that",
    "tomorrow",
    "today",
    "tonight",
    "morning",
    "evening",
    "afternoon",
    "night",
    "appointment",
    "meeting",
    "doctor",
    "hospital",
    "medicine",
    "message",
    "whatsapp",
    "calendar",
    "reminder",
    "please",
    "and",
    "also",
    "then",
    "plus",
    "aur",
    "ki",
    "ko",
    "saying",
    "telling",
}


def _strip_whatsapp_cue(text: str) -> str:
    return _WHATSAPP_PREFIX.sub("", text, count=1).strip(" ,;.:-")


def _is_name_candidate(value: str) -> bool:
    cleaned = value.strip()
    if not cleaned:
        return False
    if cleaned.lower() in _NAME_STOPWORDS:
        return False
    return bool(re.fullmatch(r"[A-Za-z][A-Za-z'\-]*(?:\s+[A-Za-z][A-Za-z'\-]*)?", cleaned))


def _extract_recipient(text: str) -> str | None:
    patterns = [
        re.compile(r"\b(?:for|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b"),
        re.compile(r"^\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b"),
        re.compile(r"^\s*([A-Za-z][A-Za-z'\-]*)\s+ko\b", re.IGNORECASE),
        re.compile(r"\b(?:for|to)\s+([A-Za-z][A-Za-z'\-]*)\b", re.IGNORECASE),
    ]
    for pattern in patterns:
        match = pattern.search(text)
        if match and _is_name_candidate(match.group(1)):
            return match.group(1).strip()
    return None


def _remove_recipient(text: str, recipient: str) -> str:
    escaped = re.escape(recipient)
    text = re.sub(rf"\b(?:for|to)\s+{escaped}\b", " ", text, count=1, flags=re.IGNORECASE)
    text = re.sub(rf"\b{escaped}\s+ko\b", " ", text, count=1, flags=re.IGNORECASE)
    text = re.sub(rf"^\s*{escaped}\b", " ", text, count=1, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip(" ,;.:-")


def _clean_message_body(text: str) -> str:
    text = text.strip(" ,;.:-")
    text = re.sub(r"^(?:that|ki)\s+", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+", " ", text).strip(" ,;.!?:-")
    return text


def _extract_message_body(text: str, recipient: str | None) -> str:
    marker = _BODY_MARKERS.search(text)
    if marker:
        body = text[marker.end():]
    else:
        body = text
        if recipient:
            body = _remove_recipient(body, recipient)

    # A short, digit-free prefix before a colon is a body marker, e.g.
    # "Rahul: I will be late". Avoid treating "10:30" as a marker.
    colon = re.search(r":\s*", body)
    if colon:
        prefix = body[: colon.start()]
        if len(prefix) <= 30 and not re.search(r"\d", prefix):
            body = body[colon.end():]

    return _clean_message_body(body)


def _parse_whatsapp(segment: str) -> tuple[ActionCreate, list[str]]:
    working = _strip_whatsapp_cue(segment)
    recipient = _extract_recipient(working)
    body = _extract_message_body(working, recipient)

    missing: list[str] = []
    clarifications: list[str] = []
    payload: dict[str, Any] = {}

    if recipient:
        payload["recipient_name"] = recipient
    else:
        missing.append("recipient_name")
        clarifications.append("Who should I prepare the WhatsApp message for?")

    if body:
        payload["message_body"] = body
    else:
        missing.append("message_body")
        if recipient:
            clarifications.append(f"What should the message to {recipient} say?")
        else:
            clarifications.append("What should the WhatsApp message say?")

    title = f"Message {recipient}" if recipient else "WhatsApp message"
    return (
        ActionCreate(
            action_type=ActionType.WHATSAPP_MESSAGE,
            title=_truncate(title, 255),
            payload=payload,
            missing_fields=missing,
        ),
        clarifications,
    )


# ---------------------------------------------------------------------------
# Summary and public entry point
# ---------------------------------------------------------------------------

def _build_summary(actions: list[ActionCreate]) -> str:
    labels: list[str] = []
    for action in actions:
        if action.action_type == ActionType.REMINDER:
            labels.append(f"reminder - {action.title}")
        elif action.action_type == ActionType.CALENDAR_EVENT:
            labels.append(f"calendar event - {action.title}")
        else:
            labels.append(f"WhatsApp message - {action.title}")

    if len(labels) == 1:
        summary = f"1 action: {labels[0]}."
    else:
        summary = f"{len(labels)} actions: " + "; ".join(labels) + "."
    return _truncate(summary, 1000)


def _coerce_reference(reference: datetime | None) -> datetime:
    if reference is None:
        return datetime.now(KOLKATA)
    if reference.tzinfo is None:
        return reference.replace(tzinfo=KOLKATA)
    return reference.astimezone(KOLKATA)


def parse_instruction(
    source_text: str,
    reference: datetime | None = None,
) -> PlanCreate:
    """Parse ``source_text`` into a draft ``PlanCreate``.

    The draft is not persisted and no action is executed. Pass the returned
    object directly to ``POST /api/v1/plans`` to persist it.
    """
    original = source_text.strip()
    text = _normalize_text(source_text)

    if not text:
        raise ParseError("Instruction must not be empty.")
    if len(text) > MAX_SOURCE_LENGTH:
        raise ParseError(
            f"Instruction must be at most {MAX_SOURCE_LENGTH} characters."
        )

    reference_dt = _coerce_reference(reference)
    segments = _split_segments(text)

    actions: list[ActionCreate] = []
    clarifications: list[str] = []

    for segment in segments:
        intent = _detect_intent(segment)
        if intent is None:
            continue

        if intent == ActionType.REMINDER:
            action, questions = _parse_reminder(segment, reference_dt)
        elif intent == ActionType.CALENDAR_EVENT:
            action, questions = _parse_calendar(segment, reference_dt)
        else:
            action, questions = _parse_whatsapp(segment)

        actions.append(action)
        clarifications.extend(questions)

    if not actions:
        raise UnsupportedInstructionError(
            "I could not identify a reminder, calendar event, or WhatsApp message "
            "in that instruction. Try phrases like 'remind me to...', "
            "'add ... to my calendar', or 'prepare a WhatsApp message for...'."
        )

    if len(actions) > MAX_ACTIONS:
        raise ParseError(
            f"An instruction can contain at most {MAX_ACTIONS} actions."
        )

    return PlanCreate(
        source_text=original,
        summary=_build_summary(actions),
        actions=actions,
        clarifications=_dedupe(clarifications)[:MAX_CLARIFICATIONS],
    )
