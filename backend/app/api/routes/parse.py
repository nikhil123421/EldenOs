"""Multilingual instruction parsing endpoint.

Uses Gemini as the primary intent-understanding engine when enabled and
configured, with a safe deterministic fallback only when appropriate. Never
persists or executes actions directly.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.config import Settings, get_settings
from app.schemas.parse import ParseRequest
from app.schemas.plan import PlanCreate
from app.services import gemini_parser, parser

logger = logging.getLogger(__name__)

router = APIRouter(tags=["parse"])


def _safe_deterministic_fallback(payload: ParseRequest) -> PlanCreate | None:
    """Run deterministic parser only when the text is non-Devanagari and clearly supported."""
    if gemini_parser.contains_devanagari(payload.source_text):
        return None
    try:
        return parser.parse_instruction(
            payload.source_text,
            reference=payload.reference_datetime,
        )
    except parser.ParseError:
        return None


@router.post("/api/v1/parse", response_model=PlanCreate)
def parse_instruction(
    payload: ParseRequest,
    settings: Settings = Depends(get_settings),
) -> PlanCreate:
    if settings.gemini_enabled and settings.gemini_configured:
        try:
            return gemini_parser.parse_with_gemini(
                payload.source_text,
                settings=settings,
                reference=payload.reference_datetime,
            )
        except parser.ParseError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
        except gemini_parser.GeminiParseError as exc:
            logger.warning("Gemini parsing failed; checking safe deterministic fallback.")
            fallback = _safe_deterministic_fallback(payload)
            if fallback is not None:
                return fallback
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    f"{exc} Your instruction is preserved above so you can try again."
                ),
            ) from exc

    # Gemini is disabled or API key is not configured: use deterministic parser
    # only for instructions it can safely understand (never misparse Devanagari Hindi).
    if gemini_parser.contains_devanagari(payload.source_text):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Hindi understanding requires GEMINI_API_KEY on the server. "
                "Add GEMINI_API_KEY to your .env file and restart EldenOS."
            ),
        )

    try:
        return parser.parse_instruction(
            payload.source_text,
            reference=payload.reference_datetime,
        )
    except parser.ParseError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc
