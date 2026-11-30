# EldenOS

EldenOS is a voice-first daily assistant designed for elderly users and their families in India. Users can speak or type natural instructions in **English, Hindi, or Hinglish** — such as medicine reminders, doctor appointments, and WhatsApp messages — and EldenOS turns them into real scheduled reminders, calendar events, and prefilled WhatsApp chats in one step.

> **Zero-config Docker startup:** EldenOS starts out of the box with `docker compose up --build` — **no `.env` file and no secret API keys required**. When `GEMINI_API_KEY` is omitted, the backend automatically uses its built-in deterministic multilingual parser. Adding a `GEMINI_API_KEY` upgrades parsing to Google Gemini (`gemini-2.5-flash`) with automatic fallback.

## Features

- **1-Step Voice or Text Execution:** Speak into the box using Wispr Flow (`Hold Down Caps Lock`) or type normally, then press **Enter** / submit — EldenOS parses and immediately runs ready actions (and only asks follow-up questions if date/time/recipient details are missing).
- **Gemini AI + Deterministic Fallback:** Uses Google Gemini (`gemini-2.5-flash`) when `GEMINI_API_KEY` is set in root `.env`, and falls back seamlessly to the deterministic rule-based Hindi/Hinglish/English parser when no key is provided.
- **Persistent Tasks Page (up to 50 tasks):** View, filter (`All`, `Reminders`, `Calendar`, `WhatsApp`), inline **Edit**, and **Delete** up to 50 saved tasks persisted in PostgreSQL across sessions.
- **Contacts Book:** Save family/doctor phone numbers (including `+91` formatting) so requests like *"Message Rahul that I'll be late"* open WhatsApp directly with the contact selected and message prefilled.
- **Windows Laptop Reminders (`tools/windows_bridge.py`):** Schedules real timed Windows reminders with **audible alerts** + an **Always-On-Top popup window** + native notification, alongside direct WhatsApp and Google Calendar launching.
- **Accessible Web & PWA UI:** Clean layered interface, large typography, spoken feedback (`en-IN` / `hi-IN` via Web Speech / `expo-speech`), and mobile-friendly responsive layout.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend / PWA | React Native + Expo SDK 58 + TypeScript (served via Expo Web + Nginx) |
| Backend | Python 3.13 + FastAPI + SQLAlchemy 2 + Alembic |
| Database | PostgreSQL 18 |
| AI Parser (Optional) | `google-genai` (`gemini-2.5-flash`) + deterministic multilingual fallback |
| Laptop Companion | Python `ThreadingHTTPServer` (`tools/windows_bridge.py`) on `127.0.0.1:8765` |
| Orchestration | Docker Compose |

## Quick Start (One Command, No `.env` Needed)

```bash
docker compose up --build
```

Once healthy, open the web app at **`http://localhost:8080`**:

| Service | URL |
| --- | --- |
| EldenOS Web App (Main UI) | http://localhost:8080 |
| Backend Health Check | http://localhost:8000/health |
| Backend Ping (through proxy) | http://localhost:8080/api/v1/ping |
| Interactive API Docs | http://localhost:8000/docs |

> `.env` is **not required**. `docker-compose.yml` supplies safe development defaults for PostgreSQL and backend settings.

### Optional: Enable Gemini AI Parsing

1. Copy `.env.example` to `.env` in the repository root:
   ```bash
   cp .env.example .env
   ```
2. Set your key in `.env` (never commit `.env` — it is listed in `.gitignore`):
   ```dotenv
   GEMINI_API_KEY=your-gemini-api-key
   GEMINI_MODEL=gemini-2.5-flash
   GEMINI_ENABLED=true
   ```
3. Rebuild/restart the backend:
   ```bash
   docker compose up -d --build
   ```

### Optional (Windows Demo): Start Laptop Reminder & App Launcher Bridge

To enable live Windows popup + sound reminders, automatic desktop WhatsApp launching, and direct Google Calendar tabs on Windows:

```powershell
python tools\windows_bridge.py
```
*(Or double-click `start-bridge.bat` on Windows.)*

You can immediately test the Windows reminder popup and audio alert with:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8765/reminder/test
```

## Example Prompts to Try

- **All three at once:**
  `Remind me to take my medicine in 1 minute, add my doctor appointment tomorrow at 10 AM to my calendar, and WhatsApp Rahul saying I will reach after the appointment`
- **Calendar:**
  `Add a dentist appointment tomorrow at 4 PM at Apollo Dental to my calendar`
- **Hinglish:**
  `Kal subah 8 baje dawai ki reminder laga do`

## Architecture

```
Browser / Installed PWA (http://localhost:8080)
   ├── /api/* ──► Nginx :80 ──► FastAPI :8000 ──► PostgreSQL 18 (db:5432)
   │                               └── Gemini 2.5 Flash (if GEMINI_API_KEY set)
   │                                   or Deterministic Fallback Parser
   └── Optional Localhost Bridge (http://127.0.0.1:8765)
                                  ├── Timed WinForms popup + sound + Toast
                                  ├── Google Calendar direct launch
                                  └── WhatsApp Desktop / Web prefilled composer
```

- PostgreSQL is kept internal to the Docker Compose network (`eldenos`).
- API keys (`GEMINI_API_KEY`) live only on the server and are never bundled into frontend code or committed to git.

## API Overview

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Verifies backend + PostgreSQL (`SELECT 1`) connectivity |
| `GET` | `/api/v1/ping` | Returns service metadata and DB status for the UI |
| `POST` | `/api/v1/parse` | Parses natural language into structured `reminder`, `calendar_event`, and `whatsapp_message` actions |
| `POST` | `/api/v1/plans` | Persists a plan and its actions transactionally |
| `GET` | `/api/v1/plans?limit=50` | Lists newest saved plans/tasks (up to 50) |
| `GET` | `/api/v1/plans/{plan_id}` | Fetches a specific plan with ordered actions |
| `POST` | `/api/v1/plans/{plan_id}/confirm` | Marks eligible actions `approved` |
| `POST` | `/api/v1/plans/{plan_id}/execute` | Transitions approved actions to `awaiting_device_execution` |
| `POST` | `/api/v1/plans/{plan_id}/actions/{action_id}/result` | Records execution outcome (`succeeded` / `failed`) and re-aggregates plan status |
| `PATCH` | `/api/v1/plans/{plan_id}/actions/{action_id}` | Updates an existing task's title/details/schedule |
| `DELETE` | `/api/v1/plans/{plan_id}/actions/{action_id}` | Deletes a task from the saved plan |

## Project Structure

```
EldenOS/
├── docker-compose.yml               # One-command stack: PostgreSQL, FastAPI, Expo Web Nginx
├── .env.example                     # Safe placeholder environment variables
├── start-bridge.bat                 # Windows launcher for local companion bridge
├── tools/
│   └── windows_bridge.py            # Windows reminder popup + sound & WhatsApp/Calendar bridge
├── backend/
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── alembic/                     # Database migrations
│   ├── app/
│   │   ├── api/routes/              # health, parse, plans (create/list/edit/delete/execute/result)
│   │   ├── core/config.py           # Pydantic settings with safe defaults (works without .env)
│   │   ├── models/                  # SQLAlchemy Plan & Action models
│   │   ├── schemas/                 # Request/response schemas
│   │   └── services/                # gemini_parser.py, parser.py (fallback), plan_service.py
│   └── tests/                       # Pytest suite
└── mobile/
    ├── Dockerfile                   # Multi-stage Node 24 Expo Web build -> Nginx runtime
    ├── nginx.conf                   # SPA serving + /api/* reverse proxy
    ├── App.tsx                      # Main iOS-style Home, Tasks, and Contacts experience
    └── src/
        ├── api/client.ts            # Typed API client
        ├── components/              # ActionCard, TasksPanel, ContactsPanel, ClarificationPanel, WhatsAppPanel, etc.
        ├── hooks/useEldenFlow.ts    # Direct execution, task persistence (50 max), bridge integration
        └── services/                # contactsBook, windowsBridgeClient, calendar/reminder/whatsapp helpers, speech
```

## Verification & Testing

Run local unit test suites:

```bash
# Backend (from backend/)
pytest -q

# Frontend typecheck & tests (from mobile/)
npm run typecheck
npm test
```

Latest verified checks:
- **Backend tests:** `112 passed` (`pytest -q`)
- **Frontend typecheck:** `tsc --noEmit` exited with `0`
- **Frontend unit tests:** `14 test files, 156 passed` (`vitest run`)
- **Docker Compose build & runtime:** `db`, `backend`, and `web` healthy; `http://localhost:8080/` (`200`), `http://localhost:8080/api/v1/ping` (`{"service":"eldenos-api","version":"0.1.0","status":"ok","db":"ok"}`), and `http://localhost:8080/api/v1/plans?limit=50` (`200`).

## Stop / Reset Docker Stack

```bash
docker compose down        # Stop containers
docker compose down -v     # Stop containers and reset database volume
```
