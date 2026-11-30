# EldenOS

EldenOS is an Android-first AI voice assistant prototype for elderly people in
India. The goal is to let someone describe everyday phone tasks in natural
language — reminders, calendar entries, WhatsApp messages — and have the
assistant turn that into clear, confirmable actions.

> **Milestone status:** EldenOS is now delivered as an installable **PWA** with
> an in-app microphone that transcribes through the **Wispr Flow Voice Interface
> API** (via the FastAPI backend). The full workflow — voice or typed input →
> parse → review → confirm → execute — works in the browser. The Android APK
> remains in the repository but is no longer the submission target.
>
> **Wispr API access is not configured on this machine**, so live transcription
> has **not** been verified against the real Wispr service. The recording,
> conversion and backend adapter are implemented and unit-tested with mocks; the
> endpoint returns a structured `503 wispr_not_configured` until a key is set.
> See [Verification status](#verification-status).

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

1. Open http://localhost:8080 (or the installed PWA).
2. Tap the large **microphone** button and speak, or type in the text box. The
   transcript is inserted into the instruction box; review and edit it.
3. Press **Prepare my plan**.
4. Review the action cards. Each card shows the category, the details EldenOS
   understood, and any missing information.
5. Press **Listen to my plan** to hear a spoken summary of the actual actions,
   dates and times. Press **Stop speaking** to stop. The same words are always
   shown in writing. Choose **English** or **हिन्दी** with the language control.
6. If a clarification appears, edit the instruction and press **Update plan**.
   The old draft is replaced by the new backend response. **Listen to what I
   need** speaks the clarification questions.
7. When the plan is complete, press **Confirm these actions**. EldenOS saves the
   plan and records your confirmation, and offers a spoken confirmation.
8. The result screen shows the plan as `confirmed` and each action as
   `approved`.
9. Press **Execute approved actions**. On Android, EldenOS requests notification
   and calendar permissions, schedules real local notifications for reminders,
   and creates real calendar events in the device's writable calendar with Expo
   Calendar. Each operation reports the actual device identifier to FastAPI.
10. Press **Listen to the results** to hear a summary built only from the
    backend's recorded results.
11. For a WhatsApp action, review the message, press **Choose recipient**, pick a
    contact in the Android contact picker, confirm the name and phone number, then
    press **Open WhatsApp**. WhatsApp opens with the message prefilled; you press
    Send yourself. EldenOS reports that the composer opened, not that a message
    was sent.
12. On the web build, device APIs are not called. Reminders and calendar events
    stay pending with an external Google Calendar draft link, and WhatsApp opens
    the generic `wa.me/?text=` link so you choose the recipient inside WhatsApp.

If saving succeeds but confirmation fails, the screen keeps the saved plan ID
and offers **Retry confirmation**. Retrying does not create a second plan.

## Spoken feedback (Expo Speech)

EldenOS reads its understanding and results aloud with `expo-speech`. Speech is
always optional and always mirrored in writing.

- **Languages:** Indian English (`en-IN`) and Hindi (`hi-IN`). English is the
  default. The app checks the device's installed voices
  (`Speech.getAvailableVoicesAsync()`) before offering a language.
- **Voice choice:** an exact `en-IN` / `hi-IN` voice is preferred, then another
  regional variant of the same language, then a bare `en` / `hi` voice. Voice
  identifiers are read at runtime; none are hardcoded.
- **Missing Hindi voice:** the language button shows **No voice**, and pressing
  **Listen** explains that spoken Hindi is unavailable while keeping the written
  summary. The app never crashes because a voice is missing.
- **Calm rate:** speech uses a rate of `0.9` and normal pitch.
- **No overlap:** starting a new summary stops the current one first. Speech is
  only started by a button press, never by a React rerender.
- **Honest results:** the spoken result summary announces only actions the
  backend recorded as `succeeded`; failed and pending actions are described by
  their real state. The full WhatsApp message is never read aloud.
- **Web:** browsers that support the Web Speech API can speak; if no voices are
  available the written summary is still shown.

## Progressive Web App (PWA)

The Expo Web export is served as an installable PWA.

- **Manifest:** `mobile/public/manifest.json` — name `EldenOS`, short name
  `EldenOS`, `display: standalone`, `start_url: /`, `scope: /`, theme `#1D4ED8`,
  background `#F7F4EE`, 192×192 and 512×512 icons plus a maskable icon.
- **Icons:** generated from the existing `mobile/assets/icon.png` into
  `mobile/public/icons/`.
- **HTML shell:** `mobile/public/index.html` adds the manifest link, Apple mobile
  web app metadata, viewport and theme color. Expo injects the hashed bundle.
- **Service worker:** `mobile/public/sw.js`, registered from
  `mobile/src/pwa/registerServiceWorker.ts` only in a secure context.
  - Network-first navigation, stale-while-revalidate for static assets.
  - **Never** caches `/api/`, transcription, audio or execution results.
  - A new version deletes older caches, so deployments are not stuck.
- **Nginx:** serves `manifest.json` as `application/manifest+json`, serves
  `sw.js` with `Cache-Control: no-store` and `Service-Worker-Allowed: /`, and
  keeps the `/api/` proxy.

Install it from Android Chrome via **Menu → Install app** (requires HTTPS or
localhost).

## In-app voice input (Wispr Flow)

The microphone is inside EldenOS; there is no external dictation app or floating
bubble.

1. Tap **Speak your instruction**. The browser asks for microphone permission.
2. EldenOS records with `MediaRecorder` (WebM/MP4 depending on the browser),
   shows a live timer, and stops automatically at **60 seconds**.
3. The recording is decoded with `AudioContext`, downmixed to mono, resampled to
   **16 kHz**, converted to **signed 16-bit PCM** and wrapped in a real WAV
   header (`mobile/src/services/audioConversion.ts`).
4. The base64 WAV is sent to `POST /api/v1/transcription/wispr`. The backend
   forwards it to Wispr with the server-side API key.
5. The transcript is **inserted** into the instruction box. It is never parsed
   or executed automatically — the user reviews and edits it.

Language modes: **Auto**, **English**, **हिन्दी**, and **English + हिन्दी**
(code-switching). Only these are offered; other languages are not claimed.

### Configuring Wispr

Voice input needs an approved Wispr organization and an API key
(<https://platform.wisprflow.ai>). Set it **only** on the server:

```bash
# root .env (git-ignored) or your deployment secret store
WISPR_FLOW_API_KEY=your-key-here
```

Then restart the backend (`docker compose up -d backend`). Without a key the
endpoint returns `503 {"code":"wispr_not_configured"}` and the PWA shows
"Voice transcription is not set up on this server yet. You can still type your
instruction." No fake transcript is ever returned.

The key is never exposed to the browser and is never placed in an
`EXPO_PUBLIC_*` variable.

The LAN-based demo requires the laptop and phone to stay on the **same Wi-Fi
network** for the whole demonstration.

1. **Start the backend with Docker Compose** on the laptop:

   ```bash
   docker compose up -d
   docker compose ps        # db, backend and web must be healthy
   ```

2. **Find the Windows LAN IP** of the active Wi-Fi adapter:

   ```powershell
   ipconfig
   ```

   Use the `IPv4 Address` of the Wi-Fi adapter, for example `192.168.1.10`.

3. **Confirm the phone and laptop are on the same Wi-Fi.** Open
   `http://<LAN-IP>:8000/health` in the phone's browser; it should return
   `{"status":"ok","db":"ok"}`. If it does not, allow inbound TCP 8000 through
   Windows Firewall for private networks.

4. **Configure the Expo preview environment variable** (public config, not a
   secret):

   ```bash
   cd mobile
   eas env:set --name EXPO_PUBLIC_API_URL --value http://<LAN-IP>:8000 --environment preview --visibility plaintext
   eas env:list --environment preview
   ```

   The `preview` profile in `mobile/eas.json` sets `environment: "preview"`,
   `distribution: "internal"` and `android.buildType: "apk"`.

5. **Build and install the APK:**

   ```bash
   eas login
   eas build --profile preview --platform android
   ```

   Install the resulting APK on the phone. The app opens without Metro and calls
   the backend at the configured LAN URL.

6. **Verify backend connectivity:** the home screen should show **Connected**.

7. **Test the three integrations** with the representative instruction:

   > "Remind me to take my medicine tomorrow at 8 AM, add my doctor's
   > appointment tomorrow at 10 AM to my calendar, and prepare a WhatsApp
   > message for Rahul saying I will meet him after the appointment."

   Confirm the reminder appears in notifications, the event appears in the
   calendar, and WhatsApp opens with the message prefilled for manual sending.

> **Cleartext HTTP:** the demo backend is plain HTTP on the LAN, so
> `android.usesCleartextTraffic` is enabled in `app.json` for this prototype.
> Production deployments must use HTTPS and remove this setting.

See [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) for the recording script.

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

The reminder, calendar, contacts and speech integrations use native modules.
Expo Go may not include the SDK 58 versions, so a development or preview build
is the reliable path.

The project is prepared with:

- `expo-dev-client`
- `expo-notifications`, `expo-calendar`, `expo-contacts`, `expo-speech` and
  their config plugins
- `mobile/eas.json` with a `development` profile (dev client, APK, internal) and
  a `preview` profile (standalone APK, internal, `environment: "preview"`)

EAS is **not authenticated** on this machine (`eas whoami` → `Not logged in`), so
no cloud build was created. To create one:

```bash
cd mobile
eas login
eas build --profile preview --platform android
```

For a development build instead:

```bash
eas build --profile development --platform android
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
│   ├── ARCHITECTURE.md
│   └── DEMO_SCRIPT.md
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
    │   ├── components/{ActionCard,ClarificationPanel,PrimaryButton,SpeechControls,StatusBanner,WhatsAppPanel}.tsx
    │   ├── hooks/{useEldenFlow.ts,useSpeech.ts}
    │   ├── services/{executionOrchestrator.ts,reminderScheduler.ts,reminderTypes.ts,calendarScheduler.ts,calendarTypes.ts,speechService.ts,speechSummary.ts}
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
- Spoken feedback uses `expo-speech`: **Listen to my plan**, **Listen to my
  confirmation** and **Listen to the results** read summaries built from the real
  backend data, with **Stop speaking** and an English/Hindi selector. The same
  words are always shown in writing.
- The spoken result summary announces only actions the backend recorded as
  `succeeded`; failed and pending actions are described honestly. The full
  WhatsApp message is never read aloud.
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

## Verification status

| Capability | Status |
| --- | --- |
| Backend parser, plan lifecycle, execution results | Verified by 91 backend tests |
| Wispr transcription endpoint and adapter | Verified by 16 backend tests with a **mocked** upstream (`httpx.MockTransport`) |
| Frontend flow, schedulers, orchestrator, speech, audio conversion, recorder, transcription client | Verified by 180 frontend tests (Vitest, mocked browser/native APIs) |
| Expo Web export | Verified (`npx expo export --platform web`) |
| Docker stack (db, backend, web) | Verified healthy; `http://localhost:8080` loads |
| PWA manifest, icons, service worker | Verified in a browser: manifest valid, service worker **activated**, secure context |
| Nginx manifest content type / `sw.js` no-store | Verified (`application/manifest+json`, `no-cache, no-store`) |
| `/api/v1/ping` through Nginx | Verified `{"status":"ok","db":"ok"}` |
| Browser parse → review → confirm → execute | Verified in a browser (3 actions, confirmed, dispatched) |
| Transcription endpoint through Nginx | Verified returns `503 wispr_not_configured` (no key configured) |
| **Live Wispr transcription** | **Not verified** — no `WISPR_FLOW_API_KEY` on this machine |
| Microphone recording on a real phone over HTTPS | **Not verified** — no HTTPS deployment available here |
| Android reminders, calendar, contacts, WhatsApp, Expo Speech | Implemented and unit-tested with mocks; not verified on a physical device |
| Standalone preview APK | Built earlier; no longer the submission target |

## Not implemented yet

- Live Wispr transcription (needs an approved organization and API key).
- A public HTTPS deployment for phone testing (see below).
- Reliable background reminders in the PWA. The browser cannot fire a
  notification while the PWA is closed without server-backed Web Push, which is
  not implemented. Reminders stay `awaiting_device_execution` on web.
- Automatic WhatsApp sending, delivery receipts or read receipts. EldenOS only
  opens the composer.
- LLM-based parsing and broader Hindi/regional-language coverage.

## HTTPS deployment for phone testing

Microphone access requires a secure context. `http://localhost:8080` works on the
laptop, but a phone needs **HTTPS**.

Practical options (none is set up in this repository):

1. **Cloudflare Tunnel** (no inbound ports, free):
   ```bash
   cloudflared tunnel --url http://localhost:8080
   ```
   Open the printed `https://…trycloudflare.com` URL on the phone. Same-origin
   `/api/` keeps working through Nginx.
2. **ngrok:** `ngrok http 8080`.
3. **A real host** with a TLS certificate and the same Nginx config.

Do not commit tunnel tokens or certificates. The backend Wispr key stays on the
server; only the web origin is exposed.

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
