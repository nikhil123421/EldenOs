"""EldenOS Windows Local Companion Bridge (127.0.0.1:8765).

Runs natively on the user's Windows laptop (outside Linux Docker) so the
EldenOS PWA can trigger real desktop capabilities during local use and demos:
  - Open WhatsApp Desktop (or WhatsApp Web) directly to a contact's chat with
    the message prefilled in the composer (never auto-sends).
  - Open a prefilled Calendar event directly in the browser or Windows Calendar
    without browser popup blockers.
  - Schedule real Windows Toast Notifications + sound chime on the laptop.
"""

from __future__ import annotations

import base64
import html
import json
import os
import re
import subprocess
import tempfile
import threading
import urllib.parse
import webbrowser
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

HOST = "127.0.0.1"
PORT = 8765
KOLKATA = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")
APP_ID = r"{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe"

_LOCK = threading.Lock()
_SCHEDULED_REMINDERS: dict[str, dict[str, Any]] = {}
_ACTIVE_TIMERS: dict[str, threading.Timer] = {}


def _parse_kolkata_datetime(
    date_str: str, time_str: str, tz_name: str = "Asia/Kolkata"
) -> datetime:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date_str):
        raise ValueError("Invalid date format (expected YYYY-MM-DD).")
    if not re.fullmatch(r"\d{2}:\d{2}", time_str):
        raise ValueError("Invalid time format (expected HH:MM).")
    year, month, day = map(int, date_str.split("-"))
    hour, minute = map(int, time_str.split(":"))
    tz = timezone.utc if tz_name.strip().upper() == "UTC" else KOLKATA
    return datetime(year, month, day, hour, minute, tzinfo=tz)


def build_whatsapp_desktop_url(phone: str | None, message: str) -> tuple[str, str]:
    encoded = urllib.parse.quote(message, safe="")
    digits = re.sub(r"\D", "", phone or "")
    if digits:
        return (
            f"whatsapp://send?phone={digits}&text={encoded}",
            f"https://web.whatsapp.com/send?phone={digits}&text={encoded}",
        )
    return (
        f"whatsapp://send?text={encoded}",
        f"https://wa.me/?text={encoded}",
    )


def build_google_calendar_url(
    *,
    title: str,
    date_str: str,
    time_str: str,
    tz_name: str = "Asia/Kolkata",
    location: str = "",
) -> str:
    start_local = _parse_kolkata_datetime(date_str, time_str, tz_name)
    end_local = start_local + timedelta(minutes=60)
    start_utc = start_local.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    end_utc = end_local.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    params: dict[str, str] = {
        "action": "TEMPLATE",
        "text": title,
        "dates": f"{start_utc}/{end_utc}",
        "details": "Prepared with EldenOS",
    }
    if location.strip():
        params["location"] = location.strip()
    return "https://calendar.google.com/calendar/render?" + urllib.parse.urlencode(params)


def _fire_windows_toast(title: str, body: str) -> None:
    safe_xml_title = html.escape(title)
    safe_xml_body = html.escape(body)
    safe_ps_body = body.replace("'", "''")
    safe_ps_title = title.replace("'", "''")
    ps_script = f"""
Add-Type -AssemblyName System.Windows.Forms | Out-Null
Add-Type -AssemblyName System.Drawing | Out-Null
try {{
  [System.Media.SystemSounds]::Exclamation.Play()
  [console]::beep(880, 140)
  [console]::beep(1174, 220)
}} catch {{}}
try {{
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml(@"
<toast duration="long">
  <visual>
    <binding template="ToastGeneric">
      <text>{safe_xml_title}</text>
      <text>{safe_xml_body}</text>
    </binding>
  </visual>
</toast>
"@)
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{APP_ID}').Show($toast)
}} catch {{}}

$form = New-Object System.Windows.Forms.Form
$form.Text = '{safe_ps_title}'
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(255, 255, 255)
$form.Size = New-Object System.Drawing.Size(380, 148)
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Location = New-Object System.Drawing.Point(($area.Right - 400), ($area.Bottom - 168))

$header = New-Object System.Windows.Forms.Panel
$header.BackColor = [System.Drawing.Color]::FromArgb(22, 23, 27)
$header.Dock = 'Top'
$header.Height = 38

$headerLbl = New-Object System.Windows.Forms.Label
$headerLbl.Text = '  EldenOS Reminder'
$headerLbl.ForeColor = [System.Drawing.Color]::White
$headerLbl.Font = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)
$headerLbl.Dock = 'Fill'
$headerLbl.TextAlign = 'MiddleLeft'
$header.Controls.Add($headerLbl)

$bodyLbl = New-Object System.Windows.Forms.Label
$bodyLbl.Text = '{safe_ps_body}'
$bodyLbl.ForeColor = [System.Drawing.Color]::FromArgb(20, 21, 26)
$bodyLbl.Font = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
$bodyLbl.Location = New-Object System.Drawing.Point(16, 48)
$bodyLbl.Size = New-Object System.Drawing.Size(348, 52)

$btn = New-Object System.Windows.Forms.Button
$btn.Text = 'Dismiss'
$btn.FlatStyle = 'Flat'
$btn.FlatAppearance.BorderSize = 0
$btn.BackColor = [System.Drawing.Color]::FromArgb(216, 206, 255)
$btn.ForeColor = [System.Drawing.Color]::FromArgb(35, 27, 75)
$btn.Font = New-Object System.Drawing.Font('Segoe UI', 9.5, [System.Drawing.FontStyle]::Bold)
$btn.Size = New-Object System.Drawing.Size(92, 30)
$btn.Location = New-Object System.Drawing.Point(272, 106)
$btn.Add_Click({{ $form.Close() }})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 15000
$timer.Add_Tick({{ $timer.Stop(); $form.Close() }})
$timer.Start()

$form.Controls.Add($btn)
$form.Controls.Add($bodyLbl)
$form.Controls.Add($header)
[void]$form.ShowDialog()
"""
    encoded = base64.b64encode(ps_script.encode("utf-16-le")).decode("ascii")
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    subprocess.Popen(
        ["powershell.exe", "-NoProfile", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
        creationflags=creation_flags,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def _launch_uri(primary_uri: str, fallback_uri: str | None = None) -> str:
    if hasattr(os, "startfile"):
        try:
            os.startfile(primary_uri)  # type: ignore[attr-defined]
            return "desktop_protocol"
        except OSError:
            if fallback_uri:
                webbrowser.open(fallback_uri)
                return "web_fallback"
            raise
    webbrowser.open(fallback_uri or primary_uri)
    return "web_fallback"


def cancel_windows_reminder(action_id: str) -> bool:
    with _LOCK:
        timer = _ACTIVE_TIMERS.pop(action_id, None)
        if timer is not None:
            timer.cancel()
        existed = _SCHEDULED_REMINDERS.pop(action_id, None) is not None
        return existed or timer is not None


def schedule_windows_reminder(
    *,
    action_id: str,
    description: str,
    date_str: str,
    time_str: str,
    tz_name: str = "Asia/Kolkata",
    reschedule: bool = False,
) -> dict[str, Any]:
    target = _parse_kolkata_datetime(date_str, time_str, tz_name)
    now = datetime.now(timezone.utc)
    delay = (target.astimezone(timezone.utc) - now).total_seconds()
    if delay < -60:
        raise ValueError("Reminder time is in the past.")
    delay = max(0.5, delay)

    with _LOCK:
        if reschedule:
            old_timer = _ACTIVE_TIMERS.pop(action_id, None)
            if old_timer is not None:
                old_timer.cancel()
            _SCHEDULED_REMINDERS.pop(action_id, None)

        existing = _SCHEDULED_REMINDERS.get(action_id)
        if existing is not None:
            return {**existing, "reused": True}

        def _on_fire() -> None:
            print(f"[REMINDER FIRED] {description}")
            _fire_windows_toast("EldenOS Reminder", description)
            with _LOCK:
                if action_id in _SCHEDULED_REMINDERS:
                    _SCHEDULED_REMINDERS[action_id]["fired"] = True

        print(f"[REMINDER SCHEDULED] '{description}' in {round(delay, 1)}s")
        timer = threading.Timer(delay, _on_fire)
        timer.daemon = True
        timer.start()
        _ACTIVE_TIMERS[action_id] = timer

        record = {
            "ok": True,
            "action_id": action_id,
            "reference_id": f"win-toast-{action_id[:8]}",
            "trigger_at": target.isoformat(),
            "delay_seconds": round(delay, 1),
            "fired": False,
            "reused": False,
        }
        _SCHEDULED_REMINDERS[action_id] = record
        return record


class _BridgeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # pragma: no cover
        return

    def _send_json(self, status: int, body: dict[str, Any]) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0 or length > 100_000:
            return {}
        data = self.rfile.read(length).decode("utf-8")
        parsed = json.loads(data)
        return parsed if isinstance(parsed, dict) else {}

    def do_OPTIONS(self) -> None:
        self._send_json(HTTPStatus.NO_CONTENT, {})

    def do_GET(self) -> None:
        if self.path == "/health":
            with _LOCK:
                count = len(_SCHEDULED_REMINDERS)
            self._send_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "platform": "windows",
                    "bridge": "eldenos-windows-bridge",
                    "scheduled_reminders": count,
                },
            )
            return

        if self.path == "/reminders":
            with _LOCK:
                items = list(_SCHEDULED_REMINDERS.values())
            self._send_json(HTTPStatus.OK, {"reminders": items})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Not found"})

    def do_POST(self) -> None:
        try:
            body = self._read_json()
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"detail": "Invalid JSON body."})
            return

        if self.path == "/whatsapp/open":
            message = str(body.get("message") or "").strip()
            phone = str(body.get("phone") or "").strip() or None
            mode = str(body.get("mode") or "desktop").strip().lower()
            if not message:
                self._send_json(
                    HTTPStatus.BAD_REQUEST, {"detail": "Message is required."}
                )
                return
            desktop_url, web_url = build_whatsapp_desktop_url(phone, message)
            if mode == "web":
                webbrowser.open(web_url)
                method = "web"
            else:
                method = _launch_uri(desktop_url, web_url)
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "operation": "whatsapp_composer_opened",
                    "method": method,
                    "has_phone": bool(phone),
                },
            )
            return

        if self.path == "/calendar/open":
            title = str(body.get("title") or "").strip()
            date_str = str(body.get("date") or "").strip()
            time_str = str(body.get("time") or "").strip()
            tz_name = str(body.get("timezone") or "Asia/Kolkata").strip()
            location = str(body.get("location") or "").strip()
            mode = str(body.get("mode") or "google").strip().lower()

            if not title or not date_str or not time_str:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"detail": "title, date, and time are required."},
                )
                return

            try:
                if mode == "ics":
                    start_local = _parse_kolkata_datetime(date_str, time_str, tz_name)
                    end_local = start_local + timedelta(minutes=60)
                    start_utc = start_local.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                    end_utc = end_local.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                    ics = "\r\n".join(
                        [
                            "BEGIN:VCALENDAR",
                            "VERSION:2.0",
                            "PRODID:-//EldenOS//Calendar//EN",
                            "BEGIN:VEVENT",
                            f"UID:eldenos-cal-{int(datetime.now().timestamp())}@eldenos.local",
                            f"DTSTART:{start_utc}",
                            f"DTEND:{end_utc}",
                            f"SUMMARY:{title}",
                            f"LOCATION:{location}",
                            "END:VEVENT",
                            "END:VCALENDAR",
                        ]
                    )
                    tmp = tempfile.NamedTemporaryFile(
                        delete=False, suffix=".ics", prefix="eldenos-"
                    )
                    tmp.write(ics.encode("utf-8"))
                    tmp.close()
                    _launch_uri(tmp.name)
                    self._send_json(
                        HTTPStatus.OK,
                        {
                            "ok": True,
                            "operation": "calendar_app_opened",
                            "method": "ics",
                        },
                    )
                    return

                url = build_google_calendar_url(
                    title=title,
                    date_str=date_str,
                    time_str=time_str,
                    tz_name=tz_name,
                    location=location,
                )
                webbrowser.open(url)
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "ok": True,
                        "operation": "calendar_draft_opened",
                        "method": "google_calendar",
                        "url": url,
                    },
                )
                return
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"detail": str(exc)})
                return

        if self.path == "/reminder/schedule":
            action_id = str(body.get("action_id") or "").strip()
            description = str(body.get("description") or "").strip()
            date_str = str(body.get("date") or "").strip()
            time_str = str(body.get("time") or "").strip()
            tz_name = str(body.get("timezone") or "Asia/Kolkata").strip()
            if not action_id or not description or not date_str or not time_str:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"detail": "action_id, description, date, and time are required."},
                )
                return
            try:
                result = schedule_windows_reminder(
                    action_id=action_id,
                    description=description,
                    date_str=date_str,
                    time_str=time_str,
                    tz_name=tz_name,
                    reschedule=bool(body.get("reschedule", False)),
                )
                self._send_json(HTTPStatus.OK, result)
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"detail": str(exc)})
            return

        if self.path == "/reminder/test":
            description = str(body.get("description") or "Take your medicine").strip()
            _fire_windows_toast("EldenOS Reminder", description)
            self._send_json(HTTPStatus.OK, {"ok": True, "fired": True})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Not found"})

    def do_DELETE(self) -> None:
        if self.path.startswith("/reminder/"):
            action_id = urllib.parse.unquote(self.path[len("/reminder/"):]).strip()
            if not action_id:
                self._send_json(HTTPStatus.BAD_REQUEST, {"detail": "action_id required"})
                return
            cancelled = cancel_windows_reminder(action_id)
            self._send_json(HTTPStatus.OK, {"ok": True, "cancelled": cancelled})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"detail": "Not found"})


def main() -> None:  # pragma: no cover
    server = ThreadingHTTPServer((HOST, PORT), _BridgeHandler)
    print(f"EldenOS Windows Bridge listening on http://{HOST}:{PORT}")
    print("Ready to launch WhatsApp, Calendar, and Windows Toast Reminders.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping EldenOS Windows Bridge.")
        server.server_close()


if __name__ == "__main__":  # pragma: no cover
    main()
