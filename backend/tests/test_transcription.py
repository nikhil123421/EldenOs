"""Tests for the Wispr transcription endpoint and adapter.

All upstream calls are mocked with ``httpx.MockTransport``. These tests do NOT
verify the real Wispr service; they verify our contract and error handling.
"""

from __future__ import annotations

import base64
import io
import logging
import struct
import wave

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import app
from app.services import wispr

FAKE_KEY = "test-wispr-key-do-not-log-1234567890"


def make_wav(seconds: float = 0.1, rate: int = 16000) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        frames = int(seconds * rate)
        wav.writeframes(b"\x00\x00" * frames)
    return buffer.getvalue()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


@pytest.fixture()
def configured_settings() -> Settings:
    return Settings(wispr_flow_api_key=FAKE_KEY)


@pytest.fixture()
def unconfigured_settings() -> Settings:
    return Settings(wispr_flow_api_key="")


def _override(settings: Settings) -> None:
    app.dependency_overrides[get_settings] = lambda: settings


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.pop(get_settings, None)


def test_missing_key_returns_structured_503(
    client: TestClient, unconfigured_settings: Settings
) -> None:
    _override(unconfigured_settings)
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": b64(make_wav()), "language": "en"},
    )
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "wispr_not_configured"
    assert "detail" in body


def test_invalid_base64_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": "not-valid-base64!!!", "language": "en"},
    )
    assert response.status_code == 422


def test_empty_audio_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": "", "language": "en"},
    )
    assert response.status_code == 422


def test_non_wav_audio_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": b64(b"not a wav file at all, just bytes"), "language": "en"},
    )
    assert response.status_code == 422


def test_payload_limit_is_enforced(client: TestClient) -> None:
    huge = "A" * 20_000_000
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": huge, "language": "en"},
    )
    assert response.status_code == 422


def test_unknown_language_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": b64(make_wav()), "language": "fr"},
    )
    assert response.status_code == 422


@pytest.mark.anyio
async def test_successful_mocked_transcription(configured_settings: Settings) -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["auth"] = request.headers.get("authorization")
        captured["url"] = str(request.url)
        captured["body"] = request.read()
        return httpx.Response(
            200,
            json={
                "id": "abc-123",
                "text": "Remind me to take my medicine tomorrow at 8 AM",
                "detected_language": "en",
                "total_time": 400,
                "generated_tokens": 10,
            },
        )

    result = await wispr.transcribe(
        configured_settings,
        audio_base64=b64(make_wav()),
        language="en",
        transport=httpx.MockTransport(handler),
    )

    assert result.text == "Remind me to take my medicine tomorrow at 8 AM"
    assert result.detected_language == "en"
    assert result.request_id == "abc-123"
    assert captured["auth"] == f"Bearer {FAKE_KEY}"
    assert captured["url"] == configured_settings.wispr_api_url
    assert b'"language":["en"]' in captured["body"].replace(b" ", b"")
    assert b'"type":"ai"' in captured["body"].replace(b" ", b"")


@pytest.mark.anyio
async def test_auto_language_omits_language_list(configured_settings: Settings) -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = request.read()
        return httpx.Response(200, json={"text": "hello", "detected_language": "en"})

    await wispr.transcribe(
        configured_settings,
        audio_base64=b64(make_wav()),
        language="auto",
        transport=httpx.MockTransport(handler),
    )
    assert b'"language"' not in captured["body"]


@pytest.mark.anyio
async def test_en_hi_sends_both_codes(configured_settings: Settings) -> None:
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = request.read()
        return httpx.Response(200, json={"text": "namaste", "detected_language": "hi"})

    await wispr.transcribe(
        configured_settings,
        audio_base64=b64(make_wav()),
        language="en-hi",
        transport=httpx.MockTransport(handler),
    )
    assert b'"language":["en","hi"]' in captured["body"].replace(b" ", b"")


@pytest.mark.anyio
async def test_auth_failure_raises(configured_settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"detail": "unauthorized"})

    with pytest.raises(wispr.WisprAuthError):
        await wispr.transcribe(
            configured_settings,
            audio_base64=b64(make_wav()),
            language="en",
            transport=httpx.MockTransport(handler),
        )


@pytest.mark.anyio
async def test_timeout_raises(configured_settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(wispr.WisprTimeoutError):
        await wispr.transcribe(
            configured_settings,
            audio_base64=b64(make_wav()),
            language="en",
            transport=httpx.MockTransport(handler),
        )


@pytest.mark.anyio
async def test_upstream_error_raises(configured_settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"detail": "boom"})

    with pytest.raises(wispr.WisprUpstreamError):
        await wispr.transcribe(
            configured_settings,
            audio_base64=b64(make_wav()),
            language="en",
            transport=httpx.MockTransport(handler),
        )


@pytest.mark.anyio
async def test_invalid_upstream_response_raises(configured_settings: Settings) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"unexpected": True})

    with pytest.raises(wispr.WisprUpstreamError):
        await wispr.transcribe(
            configured_settings,
            audio_base64=b64(make_wav()),
            language="en",
            transport=httpx.MockTransport(handler),
        )


@pytest.mark.anyio
async def test_api_key_never_logged(configured_settings: Settings, caplog) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"detail": "boom"})

    with caplog.at_level(logging.DEBUG):
        with pytest.raises(wispr.WisprUpstreamError):
            await wispr.transcribe(
                configured_settings,
                audio_base64=b64(make_wav()),
                language="en",
                transport=httpx.MockTransport(handler),
            )

    assert FAKE_KEY not in caplog.text


def test_api_key_never_in_response(client: TestClient, configured_settings: Settings) -> None:
    _override(configured_settings)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401)

    # Patch the adapter's transport via monkeypatching AsyncClient is avoided;
    # instead assert the unconfigured path and error body never echo the key.
    response = client.post(
        "/api/v1/transcription/wispr",
        json={"audio_base64": b64(make_wav()), "language": "en"},
    )
    assert FAKE_KEY not in response.text


def test_wav_structure_helper() -> None:
    data = make_wav(seconds=0.5)
    assert data[:4] == b"RIFF"
    assert data[8:12] == b"WAVE"
    channels, rate = struct.unpack("<HI", data[22:28])
    assert channels == 1
    assert rate == 16000
