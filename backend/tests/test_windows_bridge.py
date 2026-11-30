"""Unit tests for the Windows Local Companion Bridge helpers."""

from __future__ import annotations

import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tools import windows_bridge


def test_build_whatsapp_desktop_url_with_phone() -> None:
    desktop, web = windows_bridge.build_whatsapp_desktop_url(
        "+919876543210", "Hello Rahul!"
    )
    assert desktop.startswith("whatsapp://send?phone=919876543210&text=Hello")
    assert web.startswith("https://web.whatsapp.com/send?phone=919876543210&text=Hello")


def test_build_whatsapp_desktop_url_without_phone() -> None:
    desktop, web = windows_bridge.build_whatsapp_desktop_url(None, "Namaste")
    assert desktop == "whatsapp://send?text=Namaste"
    assert web == "https://wa.me/?text=Namaste"


def test_build_google_calendar_url_converts_ist_to_utc() -> None:
    url = windows_bridge.build_google_calendar_url(
        title="Doctor appointment",
        date_str="2026-12-01",
        time_str="10:00",
        tz_name="Asia/Kolkata",
        location="Apollo",
    )
    assert "text=Doctor+appointment" in url
    assert "dates=20261201T043000Z%2F20261201T053000Z" in url
    assert "location=Apollo" in url


def test_schedule_and_cancel_windows_reminder() -> None:
    tomorrow = (datetime.now(windows_bridge.KOLKATA) + timedelta(days=1)).date().isoformat()
    res = windows_bridge.schedule_windows_reminder(
        action_id="test-act-cancel",
        description="Medicine",
        date_str=tomorrow,
        time_str="08:00",
    )
    assert res["ok"] is True
    assert windows_bridge.cancel_windows_reminder("test-act-cancel") is True
    assert windows_bridge.cancel_windows_reminder("test-act-cancel") is False
