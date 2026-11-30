"""Request and response schemas for Wispr Flow transcription.

The browser sends a base64-encoded 16 kHz mono WAV recording. The backend
validates it, forwards it to Wispr, and returns only the useful transcription
fields. Raw audio is never persisted.
"""

from __future__ import annotations

import base64
import binascii
from typing import Literal

from pydantic import BaseModel, Field, field_validator

# Wispr accepts up to 25 MB / 6 minutes. EldenOS records at most 60 seconds of
# 16 kHz mono 16-bit PCM, which is ~1.9 MB, so a much smaller cap is safe.
MAX_AUDIO_BYTES = 8_000_000
MAX_BASE64_LENGTH = (MAX_AUDIO_BYTES // 3 + 1) * 4 + 4

TranscriptionLanguage = Literal["auto", "en", "hi", "en-hi"]


class TranscriptionRequest(BaseModel):
    audio_base64: str = Field(min_length=1)
    language: TranscriptionLanguage = "auto"
    # Optional text already in the instruction box, used only as context.
    before_text: str = Field(default="", max_length=2000)

    @field_validator("audio_base64")
    @classmethod
    def audio_is_valid_base64(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("audio_base64 must not be empty")
        if len(value) > MAX_BASE64_LENGTH:
            raise ValueError("audio_base64 is too large")
        try:
            decoded = base64.b64decode(value, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("audio_base64 is not valid base64") from exc
        if not decoded:
            raise ValueError("audio_base64 decodes to empty audio")
        if len(decoded) > MAX_AUDIO_BYTES:
            raise ValueError("audio is too large")
        if len(decoded) < 44 or decoded[:4] != b"RIFF" or decoded[8:12] != b"WAVE":
            raise ValueError("audio must be a WAV file")
        return value

    @field_validator("before_text")
    @classmethod
    def clean_before_text(cls, value: str) -> str:
        return value.strip()


class TranscriptionResponse(BaseModel):
    text: str
    detected_language: str | None = None
    request_id: str | None = None
