"""Wispr Flow transcription endpoint.

The browser posts a base64 16 kHz mono WAV recording. The backend validates it
and forwards it to Wispr. The API key never leaves the server.

When no key is configured the endpoint returns a structured ``503`` with
``code: "wispr_not_configured"`` so the PWA can explain the situation honestly.
It never returns a fabricated transcript.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.schemas.transcription import TranscriptionRequest, TranscriptionResponse
from app.services import wispr

logger = logging.getLogger(__name__)

router = APIRouter(tags=["transcription"])


@router.post(
    "/api/v1/transcription/wispr",
    response_model=TranscriptionResponse,
    responses={
        503: {"description": "Wispr is not configured or unavailable"},
        502: {"description": "Wispr returned an error"},
        504: {"description": "Wispr timed out"},
    },
)
async def transcribe_with_wispr(payload: TranscriptionRequest):
    settings = get_settings()

    if not settings.wispr_configured:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "code": "wispr_not_configured",
                "detail": (
                    "Wispr transcription is not configured on this server. "
                    "Set WISPR_FLOW_API_KEY to enable voice input."
                ),
            },
        )

    try:
        result = await wispr.transcribe(
            settings,
            audio_base64=payload.audio_base64,
            language=payload.language,
            before_text=payload.before_text,
        )
    except wispr.WisprNotConfiguredError:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "code": "wispr_not_configured",
                "detail": "Wispr transcription is not configured on this server.",
            },
        )
    except wispr.WisprAuthError:
        logger.warning("Wispr rejected the configured API key.")
        return JSONResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            content={
                "code": "wispr_auth_failed",
                "detail": "Wispr rejected the server's API key.",
            },
        )
    except wispr.WisprTimeoutError:
        logger.warning("Wispr transcription timed out.")
        return JSONResponse(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            content={
                "code": "wispr_timeout",
                "detail": "Wispr took too long to respond. Please try again.",
            },
        )
    except wispr.WisprUpstreamError as exc:
        logger.warning("Wispr transcription failed: %s", exc)
        return JSONResponse(
            status_code=status.HTTP_502_BAD_GATEWAY,
            content={
                "code": "wispr_upstream_error",
                "detail": "Wispr could not transcribe the audio. Please try again.",
            },
        )

    if not result.text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Wispr returned an empty transcription.",
        )

    return TranscriptionResponse(
        text=result.text,
        detected_language=result.detected_language,
        request_id=result.request_id,
    )
