"""Wispr Flow Voice Interface API adapter.

This module owns the only outbound HTTP call to Wispr. The route handler stays
thin and never touches the API key directly.

Contract (https://api-docs.wisprflow.ai/rest_api_transcribe):

    POST https://platform-api.wisprflow.ai/api/v1/dash/api
    Authorization: Bearer <API key>
    {"audio": "<base64 16kHz mono wav>", "language": ["en"], "context": {...}}

    -> {"id", "text", "detected_language", "total_time", "generated_tokens"}

Security notes:
- The API key is read from settings and never logged or returned.
- Audio and transcripts are never logged.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import httpx

from app.core.config import Settings

logger = logging.getLogger(__name__)

# Map our UI modes to Wispr's ISO 639-1 language list.
# An empty list means "auto detect".
_LANGUAGE_MAP: dict[str, list[str]] = {
    "auto": [],
    "en": ["en"],
    "hi": ["hi"],
    "en-hi": ["en", "hi"],
}


class WisprError(Exception):
    """Base class for Wispr adapter errors."""


class WisprNotConfiguredError(WisprError):
    """Raised when no API key is configured."""


class WisprAuthError(WisprError):
    """Raised when Wispr rejects the API key (HTTP 401/403)."""


class WisprTimeoutError(WisprError):
    """Raised when Wispr does not answer in time."""


class WisprUpstreamError(WisprError):
    """Raised when Wispr returns an error or an unusable response."""


@dataclass(frozen=True)
class TranscriptionResult:
    text: str
    detected_language: str | None
    request_id: str | None


def _build_payload(audio_base64: str, language: str, before_text: str) -> dict:
    payload: dict = {
        "audio": audio_base64,
        "context": {
            "app": {"name": "EldenOS", "type": "ai"},
            "dictionary_context": [],
            "textbox_contents": {
                "before_text": before_text,
                "selected_text": "",
                "after_text": "",
            },
        },
    }
    codes = _LANGUAGE_MAP.get(language, [])
    if codes:
        payload["language"] = codes
    return payload


def _parse_response(data: object) -> TranscriptionResult:
    if not isinstance(data, dict):
        raise WisprUpstreamError("Wispr returned an unexpected response.")

    text = data.get("text")
    if not isinstance(text, str):
        raise WisprUpstreamError("Wispr response did not include text.")

    detected = data.get("detected_language")
    request_id = data.get("id")
    return TranscriptionResult(
        text=text.strip(),
        detected_language=detected if isinstance(detected, str) else None,
        request_id=request_id if isinstance(request_id, str) else None,
    )


async def transcribe(
    settings: Settings,
    *,
    audio_base64: str,
    language: str,
    before_text: str = "",
    transport: httpx.AsyncBaseTransport | None = None,
) -> TranscriptionResult:
    """Send audio to Wispr and return the transcription.

    ``transport`` is injectable so tests can mock the network without patching
    global state.
    """
    if not settings.wispr_configured:
        raise WisprNotConfiguredError("Wispr API access is not configured.")

    payload = _build_payload(audio_base64, language, before_text)
    headers = {
        "Authorization": f"Bearer {settings.wispr_flow_api_key.strip()}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(
            timeout=settings.wispr_timeout_seconds,
            transport=transport,
        ) as client:
            response = await client.post(
                settings.wispr_api_url, json=payload, headers=headers
            )
    except httpx.TimeoutException as exc:
        raise WisprTimeoutError("Wispr did not respond in time.") from exc
    except httpx.HTTPError as exc:
        raise WisprUpstreamError("Could not reach Wispr.") from exc

    if response.status_code in (401, 403):
        raise WisprAuthError("Wispr rejected the API key.")
    if response.status_code == 413:
        raise WisprUpstreamError("The audio was too large for Wispr.")
    if response.status_code >= 400:
        # Never include the response body: it may echo request data.
        raise WisprUpstreamError(
            f"Wispr returned status {response.status_code}."
        )

    try:
        data = response.json()
    except ValueError as exc:
        raise WisprUpstreamError("Wispr returned invalid JSON.") from exc

    return _parse_response(data)
