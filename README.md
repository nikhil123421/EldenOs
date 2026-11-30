# EldenOS

EldenOS is an Android-first AI voice assistant prototype for elderly people in
India. The goal is to let someone describe everyday phone tasks in natural
language — reminders, calendar entries, WhatsApp messages — and have the
assistant turn that into clear, confirmable actions.

> **Milestone status:** this repository currently contains the **full-stack
> foundation only**. The app starts, the browser UI loads, and the frontend
> verifies a real backend + PostgreSQL connection. Voice input, the AI planner,
> action execution and device integrations are **not implemented yet**.

## Stack

| Layer | Technology |
| --- | --- |
| Mobile + web UI | React Native + Expo SDK 58 + TypeScript |
| Web delivery | Static Expo Web export served by Nginx |
| Backend | Python 3.13 + FastAPI |
| Database | PostgreSQL 18 |
| DB access | SQLAlchemy 2 (synchronous engine) |
| Configuration | pydantic-settings |
| Orchestration | Docker Compose |

## Architecture

```
Android phone (Expo Go)                Browser
        │                                │
        │ EXPO_PUBLIC_API_URL            │ http://localhost:8080
        ▼                                ▼
  FastAPI :8000  ◄──── /api/ proxy ────  Nginx :80
        │                                │
        │ SQLAlchemy (db:5432)           │ static Expo Web export
        ▼                                │
   PostgreSQL 18  ◄──────────────────────┘
   (Docker network only)
```

- The **web** build is a static single-page export. Nginx serves it and proxies
  `/api/` to the backend, so the browser uses one origin and no CORS.
- The **Android** build uses the same Expo codebase. It calls the backend
  directly using `EXPO_PUBLIC_API_URL`, because `localhost` on a phone refers to
  the phone itself.
- PostgreSQL is **not published** to the host. Only the backend container can
  reach it over the Compose network.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for details.

## Prerequisites

- Docker Desktop with the Linux engine running (Docker Compose v2+).
- For Android development: Node.js 22.13+ or 24.3+ and the Expo Go app.
- No API keys are required.

## Quick start (one command)

```bash
docker compose up --build
```

Then open:

| What | Address |
| --- | --- |
| Web application | http://localhost:8080 |
| Backend health | http://localhost:8000/health |
| Backend ping | http://localhost:8000/api/v1/ping |
| API docs | http://localhost:8000/docs |

The first build takes a few minutes (Node and Python dependencies). Later
starts are fast.

No `.env` file is needed. Compose supplies safe development defaults. If you
want to override them, copy `.env.example` to `.env` — but never commit it.

### Stop

```bash
docker compose down
```

### Stop and delete the database volume

```bash
docker compose down -v
```

### Rebuild after code changes

```bash
docker compose up --build
```

## Using EldenOS

1. Open http://localhost:8080 (or the Expo Go app).
2. Tap the large text box and type, or use the Wispr Flow floating button to
   dictate. Wispr Flow inserts text into the focused field; EldenOS does not
   receive raw audio or control Wispr Flow.
3. Press **Prepare my plan**.
4. Review the action cards. Each card shows the category, the details EldenOS
   understood, and any missing information.
5. If a clarification appears, edit the instruction and press **Update plan**.
   The old draft is replaced by the new backend response.
6. When the plan is complete, press **Confirm these actions**. EldenOS saves the
   plan and records your confirmation.
7. The result screen shows the plan as `confirmed` and each action as
   `approved`.
8. Press **Execute approved actions**. On Android, EldenOS requests notification
   and calendar permissions, schedules real local notifications for reminders,
   and creates real calendar events in the device's writable calendar with Expo
   Calendar. Each operation reports the actual device identifier to FastAPI.
9. For a WhatsApp action, review the message, press **Choose recipient**, pick a
   contact in the Android contact picker, confirm the name and phone number, then
   press **Open WhatsApp**. WhatsApp opens with the message prefilled; you press
   Send yourself. EldenOS reports that the composer opened, not that a message
   was sent.
10. On the web build, device APIs are not called. Reminders and calendar events
    stay pending with an external Google Calendar draft link, and WhatsApp opens
    the generic `wa.me/?text=` link so you choose the recipient inside WhatsApp.

If saving succeeds but confirmation fails, the screen keeps the saved plan ID
and offers **Retry confirmation**. Retrying does not create a second plan.

## Run the Android app with Expo Go

The Android app is **not** served by Docker. It runs through Expo Go on a
physical phone and talks to the backend container over your local network.

1. Start the backend and database:

   ```bash
   docker compose up -d db backend
   ```

2. Find your computer's LAN IPv4 address:

   ```powershell
   ipconfig
   ```

   Look for the `IPv4 Address` of your active Wi-Fi or Ethernet adapter, for
   example `192.168.1.10`.

3. Create `mobile/.env` from the example (this file is git-ignored):

   ```powershell
   Copy-Item mobile\.env.example mobile\.env
   ```

   Then set the LAN address:

   ```dotenv
   EXPO_PUBLIC_API_URL=http://192.168.1.10:8000
   ```

   Expo reads `.env` from `mobile/`, not from the repository root. The root
   `.env` is only for Docker Compose overrides.

4. Install dependencies and start Expo:

   ```bash
   cd mobile
   npm install
   npx expo start
   ```

5. Scan the QR code with Expo Go on the phone. The phone and computer must be
   on the same network.

   The home screen contains a real multiline `TextInput`. Tap it, then use the
   Wispr Flow floating button to dictate. Dictated text remains editable.

   > **SDK 58 note:** the matching Expo Go build may not be available in the app
   > stores yet. If Expo Go cannot load the project, use the EAS development
   > build described below. The reminder integration requires a development
   > build with the `expo-notifications` native module.

6. If the app shows **"One step to connect."**, `EXPO_PUBLIC_API_URL` is missing
   or the app was not restarted after changing it. `EXPO_PUBLIC_*` values are
   inlined at bundle time, so restart Expo (and use `npx expo start --clear` if
   needed).

7. If the phone cannot reach the backend, allow inbound TCP port `8000` through
   the Windows firewall for private networks.

> `EXPO_PUBLIC_*` values are bundled into the client. Never put secrets there.

## Android development build (EAS)

The reminder integration uses `expo-notifications`, a native module. Expo Go may
not include the SDK 58 version, so a development build is the reliable path.

The project is prepared with:

- `expo-dev-client`
- `expo-notifications` and its config plugin
- `mobile/eas.json` with a `development` profile (APK, internal distribution)

EAS is **not authenticated** on this machine, so no cloud build was created.
To create one:

```bash
cd mobile
eas login
eas init
eas build --profile development --platform android
```

Install the resulting APK on the phone, then run:

```bash
cd mobile
npx expo start --dev-client
```

Set `EXPO_PUBLIC_API_URL` to the computer's LAN address before starting.

If EAS is unavailable, a local native build would require a compatible Android
SDK and JDK 17; this machine does not have that toolchain.

## Reminder permissions and exact alarms

- EldenOS requests notification permission only when the user presses
  **Execute approved actions** on a plan containing reminders.
- On Android 13+, the `reminders` notification channel is created before the
  permission request.
- The app declares `POST_NOTIFICATIONS` and `SCHEDULE_EXACT_ALARM`.
- If exact-alarm permission is unavailable, EldenOS still schedules the
  reminder but clearly says Android may deliver it approximately.
- If notification permission is denied, execution does not start; the plan stays
  `confirmed` and the UI offers **Retry execution** after the user enables
  notifications.
- The action ID is the notification identifier. A retry checks existing
  scheduled notifications and reuses the same notification instead of creating
  a duplicate.

## Calendar permissions and event creation

- EldenOS requests `READ_CALENDAR` and `WRITE_CALENDAR` permissions only when the
  user presses **Execute approved actions** on a plan containing calendar events.
- Permission reason explained to the user:
  *"EldenOS needs calendar access to add your appointment to your phone's calendar."*
- Medicine notifications remain handled by Expo Notifications; no reminder
  access is requested through the Calendar API.
- Writable calendar selection: retrieves available device calendars and prefers
  the primary, synced writable calendar (`allowsModifications === true` and write
  access level). If no writable calendar exists, returns a clear error rather
  than silently creating one.
- Does not assume Google Calendar specifically; supports any writable Android
  calendar provider exposed by the device.
- Uses a clearly documented 60-minute default duration for this prototype, with
  mathematical date rollover across midnight.
- Idempotency & duplicate prevention:
  1. Persistent marker: `EldenOS action ID: <action-uuid>` stored in event notes.
  2. Action-ID-to-event-ID mapping stored in AsyncStorage.
  3. Stale mapping verification (checks if mapped event still exists on device).
  4. Missing/lost mapping recovery: searches events around the target date
     (-24h to +24h) for the action ID marker in notes before creating.
  5. If an existing event is found, it is reused and reported rather than duplicated.
- Web browser limitation: the web build resolves `calendarScheduler.web.ts`,
  which never imports native calendar modules. Calendar actions remain
  `awaiting_device_execution`, with an optional convenience button to open an
  external Google Calendar draft template.
- Development build requirement: Expo Calendar requires an EAS development build;
  it is not available in standard Expo Go for SDK 58.

## WhatsApp message preparation

EldenOS prepares a WhatsApp message and opens the composer. It never sends a
message automatically and never claims delivery or read receipts.

- **Contact picker:** the user presses **Choose recipient**, which opens the
  Android system contact picker (`Contact.presentPicker()`). EldenOS reads only
  the selected contact's full name and phone numbers. It never scans the full
  address book.
- **Permissions:** `READ_CONTACTS` is requested only when the user chooses a
  recipient. `WRITE_CONTACTS` is explicitly blocked in `app.json`.
- **Name check:** if the selected contact's name differs from the requested
  recipient, the UI shows both names and requires explicit confirmation.
- **Phone numbers:** numbers are normalized to international format. A 10-digit
  Indian number suggests `+91`, but the country code is shown and must be
  confirmed before opening WhatsApp. Multiple numbers are listed with their
  labels so the user picks one.
- **Link:** `https://wa.me/<digits>?text=<encoded-message>` for a confirmed
  number, or `https://wa.me/?text=<encoded-message>` for manual recipient
  selection. The message is URL-encoded once, preserving punctuation, newlines
  and Hindi/Hinglish text.
- **Result:** after `Linking.openURL()` resolves, EldenOS reports
  `operation: "whatsapp_composer_opened"` with `recipient_selection` and
  `send_method: "click_to_chat"`. It does not report that the message was sent.
- **Privacy:** phone numbers and message bodies are never sent to FastAPI and
  never stored in execution results.
- **Cancellation:** dismissing the contact picker leaves the action
  `awaiting_device_execution` and allows another attempt.
- **Web:** the browser cannot access contacts. The UI offers the generic
  WhatsApp link and records success only after the link-opening call resolves.

## Local backend development (optional)

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
pytest
```

To run the API outside Docker, point `DATABASE_URL` at a reachable PostgreSQL
instance. The default value targets the Compose hostname `db`, which only
resolves inside the Compose network.

## Project structure

```
EldenOS/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── README.md
├── docs/
│   └── ARCHITECTURE.md
├── backend/
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── alembic.ini
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/0001_create_plans_and_actions.py
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── app/
│   │   ├── main.py
│   │   ├── core/config.py
│   │   ├── db/{base.py,session.py}
│   │   ├── models/{plan.py,action.py,enums.py,mixins.py}
│   │   ├── schemas/{plan.py,parse.py}
│   │   ├── services/{plan_service.py,parser.py}
│   │   └── api/routes/{health.py,plans.py,parse.py}
│   └── tests/{conftest.py,test_health.py,test_models.py,test_plans_api.py,test_parser.py,test_parse_api.py}
└── mobile/
    ├── Dockerfile
    ├── nginx.conf
    ├── App.tsx
    ├── app.json
    ├── .env.example
    ├── src/
    │   ├── api/client.ts
    │   ├── components/{ActionCard,ClarificationPanel,PrimaryButton,StatusBanner}.tsx
    │   ├── hooks/useEldenFlow.ts
    │   ├── services/{executionOrchestrator.ts,reminderScheduler.ts,reminderTypes.ts,calendarScheduler.ts,calendarTypes.ts}
    │   ├── utils/format.ts
    │   └── theme.ts
    └── assets/
```

## What works in this milestone

- `docker compose up --build` starts PostgreSQL, FastAPI and the Nginx-served
  Expo Web app.
- `GET /health` runs a real `SELECT 1` and returns `503` when PostgreSQL is
  unavailable.
- `GET /api/v1/ping` returns backend and database status for the UI.
- The home screen accepts typed or dictated instructions in a real multiline
  `TextInput`, with a sample shortcut and a backend connection indicator.
- **Prepare my plan** calls `POST /api/v1/parse` and renders the actual returned
  actions as accessible reminder, calendar and WhatsApp cards.
- Missing information produces a clarification panel; editing the instruction
  and pressing **Update plan** replaces the draft with the new backend response.
- **Confirm these actions** persists the plan and records confirmation. If
  confirmation fails after saving, **Retry confirmation** reuses the same plan
  ID instead of creating another plan.
- **Execute approved actions** calls `POST /api/v1/plans/{id}/execute` and shows
  each action as `awaiting_device_execution`.
- On Android, reminder actions are scheduled as real local notifications with
  Expo Notifications, and the actual notification ID is reported to FastAPI.
- On Android, calendar actions are created in a writable device calendar with
  Expo Calendar SDK 58, and the actual event ID is reported to FastAPI.
- Calendar permissions (`READ_CALENDAR`, `WRITE_CALENDAR`) and notification
  permissions are requested only at execution time.
- Action IDs are stable idempotency keys: duplicate calendar events and notifications
  are prevented on retries, with automatic recovery through notes action markers.
- If no writable calendar is available, EldenOS clearly reports the limitation
  instead of silently failing or creating empty calendars.
- On Android, WhatsApp actions open the system contact picker, confirm the
  recipient and phone number, and open the WhatsApp composer with the message
  prefilled. The user presses Send manually.
- WhatsApp results record only `whatsapp_composer_opened`; no phone number or
  message body is sent to FastAPI.
- The web build never calls native notification, calendar or contact APIs and
  leaves device actions `awaiting_device_execution`, offering an external Google
  Calendar draft link and the generic WhatsApp link.
- `POST /api/v1/plans/{id}/actions/{action_id}/result` records a device success
  or failure and re-aggregates the plan.
- The UI never claims that an action was executed; it shows
  `awaiting_device_execution` until a device result is reported.
- An individual failure in one category (e.g. calendar permission denied) does not
  stop independent actions of another category (e.g. reminders) from completing.
- The Android app is designed to show a clear configuration message when
  `EXPO_PUBLIC_API_URL` is missing (not yet verified on a physical device).
- `POST /api/v1/parse` converts a natural-language instruction into a draft
  plan without persisting it or executing anything.
- `POST /api/v1/plans` persists a plan and its ordered actions transactionally.
- `GET /api/v1/plans/{id}` returns the plan with actions ordered by position.
- `POST /api/v1/plans/{id}/confirm` records confirmation and moves eligible
  actions to `approved`. **It does not execute anything.**
- Alembic migrations run automatically before Uvicorn starts.

## Verify the foundation

With the stack running:

```bash
curl http://localhost:8000/health
# {"status":"ok","db":"ok"}

curl http://localhost:8000/api/v1/ping
# {"service":"eldenos-api","version":"0.1.0","status":"ok","db":"ok"}

curl http://localhost:8080/api/v1/ping
# same payload, reached through the Nginx reverse proxy
```

To prove the database check is real, stop PostgreSQL and call `/health` again:

```bash
docker compose stop db
curl -i http://localhost:8000/health
# HTTP/1.1 503 Service Unavailable
# {"status":"degraded","db":"unavailable"}

docker compose start db
```

## Instruction parsing API

`POST /api/v1/parse` converts a natural-language instruction into a draft
`PlanCreate` object. It is deterministic, rule-based, and works without an LLM
key. The draft is **not persisted** and no action is executed.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/parse` | Parse an instruction into a draft plan |

### Example

```bash
curl -X POST http://localhost:8000/api/v1/parse \
  -H "Content-Type: application/json" \
  -d '{
    "source_text": "Remind me to take my medicine tomorrow at 8 AM, add my doctor appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp message for Rahul saying I will meet him after the appointment."
  }'
```

The response is a `PlanCreate` draft with three actions. Pass it unchanged to
`POST /api/v1/plans` to persist it:

```bash
curl -X POST http://localhost:8000/api/v1/plans \
  -H "Content-Type: application/json" \
  -d @draft.json
```

### Supported action categories

| Type | Example | Required payload fields |
| --- | --- | --- |
| `reminder` | "Remind me to take my medicine tomorrow at 8 AM" | `description`, `date`, `time` |
| `calendar_event` | "Add my doctor's appointment tomorrow at 10 AM to my calendar" | `title`, `date`, `time` |
| `whatsapp_message` | "Prepare a WhatsApp message for Rahul saying I will be late" | `recipient_name`, `message_body` |

All reminder and calendar payloads include `"timezone": "Asia/Kolkata"`.
Calendar payloads may include `location` when it is explicitly stated.

### Missing fields and clarifications

Missing information is omitted from the payload and listed in
`missing_fields`. The draft also contains concise clarification questions:

- Missing time: `"time"` + "What time should I remind you about ...?"
- Ambiguous hour: `"time_period"` + "Did you mean 8 AM or 8 PM?"
- Missing date: `"date"` + "When should I remind you about ...?"
- Missing WhatsApp recipient: `"recipient_name"` + "Who should I prepare the WhatsApp message for?"
- Missing WhatsApp body: `"message_body"` + "What should the message to Rahul say?"

A plan with any missing fields is persisted as `needs_clarification` by
`POST /api/v1/plans`. Complete actions in the same instruction are preserved.

### Date and time conventions

- Timezone: `Asia/Kolkata` (+05:30, no DST).
- Dates are stored as `YYYY-MM-DD`; times as 24-hour `HH:MM`.
- `today`, `tomorrow`, `day after tomorrow`, `aaj`, `kal`, `parso` are supported.
- `kal` is interpreted as tomorrow only in a clearly future-oriented action
  (reminder/calendar). Otherwise the parser asks for clarification.
- A bare weekday means the next occurrence strictly after the reference date.
  If the reference date is that weekday, it means the following week.
- An explicit month/day without a year uses the reference year when the date is
  today or later, otherwise the following year.
- `8 AM`, `8 PM`, `08:30`, `20:30`, `8 in the morning`, `6 in the evening`,
  `8 baje subah`, and `subah 8 baje` are supported.
- A bare hour such as "at 8" or "8 baje" is ambiguous and produces a
  clarification instead of a guessed AM/PM.

### Deterministic limitations

This is an initial rule-based parser, not a general language model. It supports
English and a small set of common Hinglish patterns. It does not understand
arbitrary Hindi or regional-language sentences, free-form relative dates such
as "next month", recurring reminders, or multiple recipients. Unsupported
instructions return HTTP 422 with a clear message. The optional LLM layer can
extend coverage later without changing the `PlanCreate` contract.

## Plan lifecycle API

A plan is one user instruction plus one or more structured actions. The API
stores the plan and coordinates execution; the device performs the actual
operations.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/plans` | Create a plan and its actions (HTTP 201) |
| `GET` | `/api/v1/plans/{id}` | Retrieve a plan with actions ordered by position |
| `POST` | `/api/v1/plans/{id}/confirm` | Record confirmation; actions become `approved` |
| `POST` | `/api/v1/plans/{id}/execute` | Dispatch approved actions to the client |
| `POST` | `/api/v1/plans/{id}/actions/{action_id}/result` | Record a device execution result |

### Create a plan

```bash
curl -X POST http://localhost:8000/api/v1/plans \
  -H "Content-Type: application/json" \
  -d '{
    "source_text": "Remind me to take my medicine tomorrow at 8 and add my doctor appointment at 10 to my calendar.",
    "summary": "A medicine reminder and a calendar event.",
    "actions": [
      {"action_type": "reminder", "title": "Take medicine", "payload": {"description": "Take medicine", "date": "2026-11-28", "time": "08:00", "timezone": "Asia/Kolkata"}, "missing_fields": []},
      {"action_type": "calendar_event", "title": "Doctor appointment", "payload": {"title": "Doctor appointment", "date": "2026-11-28", "time": "10:00", "timezone": "Asia/Kolkata"}, "missing_fields": []}
    ],
    "clarifications": []
  }'
```

The response is the complete plan. A plan with clarification questions or any
action missing required fields is created as `needs_clarification`; otherwise
it is `pending_confirmation`.

### Confirm a plan

```bash
curl -X POST http://localhost:8000/api/v1/plans/<plan-id>/confirm
```

A `pending_confirmation` plan becomes `confirmed`, and its eligible actions
become `approved`. Confirmation is idempotent. A plan that needs clarification,
or is already in a terminal state, returns HTTP 409. Confirmation does not
execute anything; use the execution endpoint next.

### Start execution

```bash
curl -X POST http://localhost:8000/api/v1/plans/<plan-id>/execute
```

A `confirmed` plan becomes `executing`, and its `approved` actions become
`awaiting_device_execution`. The response contains the ordered action jobs with
their real payloads. Repeated calls are safe: an executing plan returns its
existing jobs, and a terminal plan returns its final state without re-running
anything.

### Record an action result

```bash
curl -X POST http://localhost:8000/api/v1/plans/<plan-id>/actions/<action-id>/result \
  -H "Content-Type: application/json" \
  -d '{
    "status": "succeeded",
    "result": {
      "platform": "android",
      "operation": "notification_scheduled",
      "reference_id": "device-notification-id"
    }
  }'
```

A failed result must include `error_message`:

```json
{"status": "failed", "error_message": "Notification permission denied"}
```

The backend records the result transactionally and re-aggregates the plan:

| Action outcomes | Plan status |
| --- | --- |
| All succeeded | `completed` |
| Some succeeded, some failed | `partially_completed` |
| All failed | `failed` |
| Any still awaiting device execution | `executing` |

Identical repeated submissions are idempotent. A conflicting result for an
already terminal action returns HTTP 409.

### Client-side versus server-side responsibilities

FastAPI cannot schedule an Android notification, create a device calendar event
or open WhatsApp. The backend is the coordinator:

- It validates the plan state and dispatches approved jobs.
- It records the results the client reports.
- It aggregates the final plan status.

The Expo app performs the actual device operations in the next milestones:

- Expo Notifications for reminders.
- Expo Calendar for calendar events.
- React Native Linking for WhatsApp deep links.

The backend never fabricates a result. An action becomes `succeeded` only after
the client submits a valid success result.

### Lifecycle states

Plan: `needs_clarification` → `pending_confirmation` → `confirmed` →
`executing` → `completed` / `partially_completed` / `failed`, plus `cancelled`.

Action: `needs_clarification` → `pending_confirmation` → `approved` →
`awaiting_device_execution` → `succeeded` / `failed`, plus `skipped`.

## Not implemented yet

- Automatic WhatsApp sending, delivery receipts or read receipts. EldenOS only
  opens the composer.
- Physical Android verification of reminders, calendar events and WhatsApp
  contact selection. The code is implemented and unit-tested (105 passing
  frontend tests, 91 passing backend tests); EAS is unauthenticated on this
  machine so no cloud development build was created.
- LLM-based parsing and broader Hindi/regional-language coverage.
- LLM integration (the `LLM_ENABLED` / `OPENAI_API_KEY` settings are reserved).
- Physical-device verification of Wispr Flow dictation. The editable input is
  implemented; device testing is manual.

## Troubleshooting

**`docker info` fails / cannot connect to the Docker API**
Start Docker Desktop and wait for the Linux engine to report "running".

**Port 5432 is already in use**
This project deliberately does not publish PostgreSQL to the host, so a local
PostgreSQL install does not conflict. If you add a mapping for debugging, use
`5433:5432`.

**Port 8000 or 8080 is already in use**
Stop the conflicting process or change the host side of the mapping in
`docker-compose.yml`.

**The web page loads but shows "We can't reach EldenOS."**
Check `docker compose ps` and `docker compose logs backend`. The backend
healthcheck must be healthy before Nginx starts.

**Expo Web export fails inside Docker with a missing Rollup/Lightning CSS
binary**
The committed `package-lock.json` must include Linux optional dependencies.
Regenerate it inside Linux if necessary (see `docs/ARCHITECTURE.md`).
