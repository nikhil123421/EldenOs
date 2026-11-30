# EldenOS Architecture

This document describes the foundation milestone: how the Android app, the
Expo Web export, Nginx, FastAPI and PostgreSQL communicate.

## Components

| Component | Container / process | Responsibility |
| --- | --- | --- |
| `web` | `nginx:alpine` | Serves the static Expo Web export and reverse-proxies `/api/` |
| `backend` | `python:3.13-slim` + Uvicorn | FastAPI application, configuration, database checks |
| `db` | `postgres:18-alpine` | Persistent PostgreSQL database |
| Android app | Expo Go on a phone | Same React Native codebase, calls the backend directly |

## Network topology

```
                    Docker Compose network: eldenos
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│  ┌─────────────┐      /api/*       ┌──────────────────────┐  │
│  │    web      │ ────────────────► │      backend         │  │
│  │ nginx :80   │                   │  uvicorn :8000       │  │
│  │             │                   │                      │  │
│  │ static dist │                   │  SQLAlchemy          │  │
│  └─────────────┘                   └──────────┬───────────┘  │
│        ▲                                      │ db:5432      │
│        │                                      ▼              │
│        │                           ┌──────────────────────┐  │
│        │                           │         db           │  │
│        │                           │  postgres:18-alpine  │  │
│        │                           │  volume: pgdata      │  │
│        │                           └──────────────────────┘  │
└────────┼─────────────────────────────────────────────────────┘
         │ host port 8080
         │
   Browser (Expo Web)

   Android phone ──► host port 8000 ──► backend
                     (EXPO_PUBLIC_API_URL)
```

Only two host ports are published:

- `8080` → `web:80`
- `8000` → `backend:8000`

PostgreSQL is **not** published. The host's own PostgreSQL on `5432` is
therefore irrelevant to this stack.

## Request flows

### Web

1. The browser loads `http://localhost:8080`.
2. Nginx serves `index.html` and the hashed Expo bundle from
   `/usr/share/nginx/html`.
3. The app calls `GET /api/v1/ping` on the same origin.
4. Nginx matches `location /api/` and proxies to `http://backend:8000`,
   preserving the path.
5. FastAPI runs `SELECT 1` through SQLAlchemy and returns JSON.
6. If the backend is unreachable, Nginx returns
   `503 {"detail":"Backend temporarily unavailable"}`.

Because the browser only talks to one origin, no CORS configuration is needed
for the web build. CORS remains permissive for local Expo development.

### Android

1. Expo Go loads the JavaScript bundle from the Metro dev server on the
   developer machine.
2. The app reads `EXPO_PUBLIC_API_URL` (for example
   `http://192.168.1.10:8000`) and calls `/api/v1/ping` directly.
3. If the variable is missing, the UI shows a configuration message instead of
   silently calling `localhost`, which would point at the phone.

`EXPO_PUBLIC_*` values are inlined into the bundle at build time. They are
public by definition and must never contain secrets.

## Configuration

`backend/app/core/config.py` uses `pydantic-settings`:

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+psycopg2://elden:elden_dev_password@db:5432/eldenos` | Compose overrides with the same internal hostname |
| `DB_CONNECT_TIMEOUT_SECONDS` | `3` | Keeps health checks fast |
| `ENVIRONMENT` | `development` | Informational |
| `LLM_ENABLED` | `false` | Reserved for the next milestone |
| `OPENAI_API_KEY` | empty | Never required at startup |
| `CORS_ORIGINS` | `*` | Comma-separated list |

No `.env` file is required. `pydantic-settings` reads one if present, but the
defaults are sufficient for Compose.

## Health and startup ordering

```
db (pg_isready) ──healthy──► backend (/health) ──healthy──► web (GET /)
```

- `db` healthcheck: `pg_isready -U elden -d eldenos`.
- `backend` healthcheck: Python standard-library `urllib` request to
  `http://127.0.0.1:8000/health`. `curl` is not installed in
  `python:3.13-slim`.
- `web` healthcheck: BusyBox `wget` against `http://127.0.0.1/`.

`/health` returns `200 {"status":"ok","db":"ok"}` only after a real
`SELECT 1`. If PostgreSQL is down it returns
`503 {"status":"degraded","db":"unavailable"}`. The Docker healthcheck treats
any non-200 response as unhealthy, so `web` will not start until the backend
can actually reach the database.

## Database

- PostgreSQL 18 changed its default `PGDATA` to
  `/var/lib/postgresql/18/docker` and its declared volume to
  `/var/lib/postgresql`. The Compose volume is mounted at
  `/var/lib/postgresql` accordingly.
- The engine is synchronous (`create_engine`) with `pool_pre_ping=True`.
- `get_db()` yields a request-scoped `Session` and closes it in `finally`.
- `check_database()` logs only the exception class name. Connection strings and
  passwords never appear in logs or API responses.
- `plans` and `actions` are created by Alembic migration
  `0001_create_plans_and_actions`. The backend entrypoint runs
  `alembic upgrade head` before Uvicorn starts.
- UUID and JSON columns use SQLAlchemy's generic `Uuid` and `JSON` types, so the
  same models work on PostgreSQL and in isolated SQLite tests.
- `actions` has a unique constraint on `(plan_id, position)` and a cascading
  foreign key to `plans`.

## Plan lifecycle

```
POST /api/v1/plans
        │
        ├── clarifications or missing fields ──► needs_clarification
        │                                          (confirmation returns 409)
        └── otherwise ─────────────────────────► pending_confirmation
                                                   │
                                    POST .../confirm
                                                   ▼
                                               confirmed
                                          actions: approved
                                                   │
                                    POST .../execute
                                                   ▼
                                               executing
                                    actions: awaiting_device_execution
                                                   │
                          POST .../actions/{id}/result (per action)
                                                   ▼
                          completed / partially_completed / failed
```

Confirmation is a safety boundary: it records the user's decision and moves
eligible actions to `approved`, but it never executes an action, never marks an
action `succeeded`, and never fabricates a result. Repeated confirmation is
idempotent.

## Execution orchestration

The backend is a coordinator, not a device executor. FastAPI cannot schedule an
Android notification, create a device calendar event or open WhatsApp, so the
Expo app performs those operations and reports the outcome.

### Start execution

`POST /api/v1/plans/{id}/execute`

- Requires a `confirmed` plan.
- Atomically moves the plan to `executing` and every `approved` action to
  `awaiting_device_execution`.
- Returns the ordered action jobs with their stored payloads.
- Repeated calls are safe: an executing plan returns its existing jobs; a
  terminal plan returns its final state without re-running anything.

### Record a result

`POST /api/v1/plans/{id}/actions/{action_id}/result`

- Accepts only `succeeded` or `failed`.
- A success must include a JSON `result` with an `operation`; a failure must
  include `error_message`.
- The action must belong to the plan and be `awaiting_device_execution` (or
  `executing`).
- Identical repeated submissions are idempotent; a conflicting result for a
  terminal action returns HTTP 409.

### Aggregation

| Action outcomes | Plan status |
| --- | --- |
| All succeeded | `completed` |
| Some succeeded, some failed | `partially_completed` |
| All failed | `failed` |
| Any still awaiting device execution | `executing` |

The plan never becomes `completed` while an action is still pending. The backend
never marks an action `succeeded` on its own; only a valid client result does.

### Idempotency guarantees

- Action IDs are stable and are the unit of idempotency.
- Starting execution twice does not duplicate jobs.
- Submitting the same result twice returns the existing state.
- Submitting a different result for a terminal action is rejected.
- The mobile executor must use the action ID as its device-operation key so a
  retry does not schedule the same reminder or calendar event twice.

## Instruction parser

`POST /api/v1/parse` turns an instruction into a draft `PlanCreate` without
touching the database. The parser lives in
`backend/app/services/parser.py` and uses only the standard library.

### Segmentation

The parser scans clause boundaries (commas, semicolons, sentence ends, and the
connectors "and", "also", "then", "plus", "aur"). A boundary becomes a new
action only when the following clause contains a supported intent cue. This
keeps message bodies intact:

- "Prepare a message for Rahul saying I will call him tomorrow and tell him
  about the appointment" stays one WhatsApp action.
- "Prepare a message for Rahul saying hello, remind me to take my medicine
  tomorrow at 8 AM" becomes two actions.

### Intent cues

| Intent | Cues |
| --- | --- |
| Reminder | `remind`, `reminder`, `yaad dila` |
| Calendar | `calendar`, `schedule`, `add/put/create ... appointment/meeting/visit/event` |
| WhatsApp | `whatsapp`, `message`, `text`, `bhej`, `prepare/draft/send ... message` |

Reminder cues take precedence, so "remind me about my appointment" is a
reminder, not a calendar event.

### Payload contract

| Type | Payload |
| --- | --- |
| `reminder` | `description`, `date` (`YYYY-MM-DD`), `time` (`HH:MM`), `timezone` (`Asia/Kolkata`) |
| `calendar_event` | `title`, `date`, `time`, `timezone`, optional `location` |
| `whatsapp_message` | `recipient_name`, `message_body` |

Missing values are omitted from the payload and listed in `missing_fields`.
An hour without AM/PM is reported as `time_period`, not guessed.

### Determinism

The parser accepts an optional reference datetime. The API exposes it as
`reference_datetime` for tests and demos; production callers omit it and the
parser uses the current time in `Asia/Kolkata`. Identical input and reference
produce identical output. No network, LLM or external NLP dependency is used.

## Frontend structure

- `mobile/App.tsx` — the home screen: instruction input, review, clarification
  and confirmation states.
- `mobile/src/api/client.ts` — typed API client for ping, parse, create and
  confirm; platform-aware base URL, timeouts and friendly errors.
- `mobile/src/hooks/useEldenFlow.ts` — screen-level state machine for input,
  draft, parsing, confirmation, persisted plan ID and errors.
- `mobile/src/hooks/useSpeech.ts` — spoken-feedback state (language, status,
  availability) and listen/stop actions.
- `mobile/src/hooks/useVoiceInput.ts` — microphone state machine (idle,
  recording, processing, error) and transcript insertion.
- `mobile/src/services/browserRecorder.web.ts` — browser recording and WAV
  conversion; `browserRecorder.ts` is the native stub.
- `mobile/src/services/audioConversion.ts` — pure downmix/resample/PCM/WAV/base64
  helpers.
- `mobile/src/components/VoiceInput.tsx` — large microphone control, timer,
  language selector and error display.
- `mobile/src/pwa/registerServiceWorker.ts` — PWA service worker registration.
- `mobile/src/services/speechService.ts` — Expo Speech wrapper with voice
  selection, overlap prevention and graceful fallback.
- `mobile/src/services/speechSummary.ts` — pure spoken-summary builders from
  real backend data.
- `mobile/src/components/SpeechControls.tsx` — large Listen/Stop controls,
  language selector and the written summary.
- `mobile/src/components/ActionCard.tsx` — accessible reminder/calendar/WhatsApp
  card with friendly date/time formatting.
- `mobile/src/components/ClarificationPanel.tsx` — missing-detail questions.
- `mobile/src/components/PrimaryButton.tsx` — large accessible action button.
- `mobile/src/components/StatusBanner.tsx` — info/success/warning/error banner.
- `mobile/src/utils/format.ts` — ISO date/time to friendly labels.
- `mobile/src/theme.ts` — large-type, high-contrast design tokens.
- `mobile/app.json` — `web.bundler: "metro"`, `web.output: "single"`.

The web export is produced at image build time with
`npx expo export --platform web`. Metro's development server is never exposed
to evaluators.

## Frontend flow

```
input text
   │  Prepare my plan
   ▼
POST /api/v1/parse ──► draft (actions + clarifications)
   │
   ├── clarifications or missing fields ──► clarification panel
   │                                          edit + Update plan
   │                                          (reparse replaces the draft)
   └── complete ──► review cards
                      │  Confirm these actions
                      ▼
              POST /api/v1/plans  (persist once)
                      │
                      ▼
              POST /api/v1/plans/{id}/confirm
                      │
                      ├── success ──► confirmed + approved cards
                      │                  │  Execute approved actions
                      │                  ▼
                      │          POST /api/v1/plans/{id}/execute
                      │                  │
                      │                  ▼
                      │          executing + awaiting_device_execution cards
                      │                  │
                      │                  ▼
                      │          executePlanActions (Android)
                      │          ├── reminderScheduler (Expo Notifications)
                      │          │   ├── permission + channel
                      │          │   ├── reuse existing notification by action ID
                      │          │   └── scheduleNotificationAsync
                      │          ├── calendarScheduler (Expo Calendar SDK 58)
                      │          │   ├── READ/WRITE_CALENDAR permissions
                      │          │   ├── writable calendar selection
                      │          │   ├── reuse existing event via notes marker / AsyncStorage
                      │          │   └── calendar.createEvent
                      │          └── POST .../actions/{id}/result (per action)
                      │                  │
                      │                  ▼
                      │          reminder: succeeded
                      │          calendar: succeeded
                      │          WhatsApp: awaiting_device_execution
                      │                  │  Choose recipient → Open WhatsApp
                      │                  ▼
                      │          whatsappContactResolver (expo-contacts)
                      │          ├── Contact.presentPicker()
                      │          ├── getFullName() + getPhones()
                      │          ├── name + country-code confirmation
                      │          └── whatsappService.openWhatsAppComposer()
                      │                  │
                      │                  ▼
                      │          POST .../actions/{id}/result
                      │          operation: whatsapp_composer_opened
                      └── failure ──► keep plan ID, offer Retry confirmation
```

The client never marks an action `succeeded` without a real device result.
Confirmation only records approval. On Android, the reminder and calendar
schedulers perform actual device operations and report real IDs. WhatsApp is
interactive: the user selects a contact, confirms the number, and opens the
composer, and the backend records only that the composer opened. On web, no
native device APIs are called. The web build calls the same relative `/api/...`
paths as the direct backend API; Nginx proxies them unchanged, and the two paths
return identical parser results for the same request body.

## Reminder execution

`mobile/src/services/reminderScheduler.ts` (native) and
`reminderScheduler.web.ts` (web stub) implement local reminders.

### Android flow

1. The user presses **Execute approved actions** on a plan containing reminders.
2. `ensureReminderPermissions()` creates the `reminders` channel, requests
   notification permission, and checks exact-alarm permission.
3. `POST /api/v1/plans/{id}/execute` returns the approved jobs.
4. For each `reminder` action, `scheduleReminder()`:
   - validates `date`, `time` and `timezone`;
   - converts the wall-clock time to an absolute `Date` (Asia/Kolkata is a fixed
     +05:30 offset);
   - rejects past times;
   - looks for an existing scheduled notification with
     `data.eldenosActionId === action.id`;
   - schedules with `identifier: action.id` and the `reminders` channel;
   - stores the action-ID-to-notification-ID mapping in AsyncStorage.
5. The actual notification ID is reported to
   `POST /api/v1/plans/{id}/actions/{action_id}/result` with
   `operation: "notification_scheduled"`.
6. Calendar actions are handled by the calendar scheduler; WhatsApp actions are
   left `awaiting_device_execution`.

### Idempotency

- The action ID is the stable identity and the notification identifier.
- A retry checks Expo's scheduled notifications and the AsyncStorage mapping
  before scheduling.
- If scheduling succeeded but the result report failed, the next retry finds the
  existing notification and reports its ID instead of scheduling another.
- The backend also treats identical result submissions as idempotent.

### Permissions and exact alarms

- `POST_NOTIFICATIONS` and `SCHEDULE_EXACT_ALARM` are declared in `app.json`.
- The channel is created before the Android 13+ permission request.
- If exact-alarm permission is unavailable, the reminder is still scheduled but
  the UI states that Android may deliver it approximately.
- If notification permission is denied, execution does not start; the plan stays
  `confirmed` and the UI offers **Retry execution**.

### Web

The web build resolves `reminderScheduler.web.ts`, which never imports or calls
native notification APIs. It returns an explicit unsupported result, and the UI
leaves reminders `awaiting_device_execution`.

## Calendar event execution

`mobile/src/services/calendarScheduler.ts` (native), `calendarTypes.ts` (shared)
and `calendarScheduler.web.ts` (web stub) implement Android calendar events.

### Android flow

1. The user presses **Execute approved actions** on a plan containing calendar events.
2. `ensureCalendarPermissions()` requests `READ_CALENDAR` and `WRITE_CALENDAR`
   permissions only at execution time.
3. For each `calendar_event` action, `scheduleCalendarEvent()`:
   - validates `title`, `date`, `time` and `timezone`;
   - converts wall-clock date/time to absolute UTC `startDate` (+05:30 for Asia/Kolkata);
   - computes `endDate` using a default 60-minute duration with automatic date rollover;
   - rejects past times;
   - selects the best writable device calendar;
   - checks for an existing event with persistent marker `EldenOS action ID: <uuid>`;
   - creates the event with title, dates, timezone, notes marker, and optional location;
   - stores the action-ID-to-event-ID mapping in AsyncStorage.
4. The actual event ID and calendar title are reported to
   `POST /api/v1/plans/{id}/actions/{action_id}/result` with
   `operation: "calendar_event_created"`.

### Calendar selection strategy

`selectWritableCalendar()` retrieves available device calendars and selects the
most appropriate writable one:
1. Filters for calendars where `allowsModifications === true` and access level is not read-only.
2. Prefers a primary and synced calendar (`isPrimary && isSynced`).
3. Prefers a primary calendar (`isPrimary`).
4. Prefers a synced calendar (`isSynced`).
5. Falls back to the first writable calendar.
6. If no writable calendar exists, returns a clear error rather than silently creating one.

Does not require Google Calendar specifically and supports other writable Android
calendar providers where the Expo API allows it.

### Idempotency and duplicate prevention

- The persistent marker `EldenOS action ID: <action-uuid>` is stored in the event's `notes`.
- `findExistingCalendarEvent()` checks AsyncStorage for a stored event ID and verifies
  that the event still exists on the device.
- If the AsyncStorage mapping is missing or stale, it searches events around the target
  date (-24h to +24h) for the action marker in notes.
- If an existing event is found, it is reused and reported rather than duplicated.
- If the stored event was deleted from the device, the stale mapping is removed and a
  new event is created.

### Default duration and date rollover

- Prototype default duration is 60 minutes (`DEFAULT_CALENDAR_EVENT_DURATION_MINUTES = 60`).
- Mathematical date rollover is guaranteed by UTC epoch offset calculation (e.g. 23:30 start
  advances to 00:30 next day).

### Web fallback

- `calendarScheduler.web.ts` never calls native calendar APIs and returns an explicit
  `unsupported_platform` status.
- Calendar actions remain `awaiting_device_execution` on web.
- `getWebCalendarDraftUrl()` optionally creates a Google Calendar template link for
  browser users to view a draft externally, but this is never treated as executed.

### Development build requirement (EAS)

Expo Calendar and Expo Contacts are not bundled in standard Expo Go for SDK 58.
They require an EAS development build (`mobile/eas.json` development profile)
with the native modules.

## WhatsApp message preparation

`mobile/src/services/whatsappContactResolver.ts` (native) and
`whatsappContactResolver.web.ts` (web stub) handle recipient selection.
`whatsappService.ts` builds and opens the Click to Chat link.

### Android flow

1. The user presses **Choose recipient** on a WhatsApp action.
2. `pickWhatsAppContact()` requests `READ_CONTACTS` only at that moment, then
   calls `Contact.presentPicker()`.
3. Only the selected contact is read: `getFullName()` and `getPhones()`.
4. The UI shows the requested recipient, the selected contact, the message, and
   the available phone numbers with labels.
5. If the selected name differs from the requested recipient, the user must
   confirm the person explicitly.
6. A 10-digit Indian number suggests `+91`; the country code is shown and must
   be confirmed. Other lengths without a country code are rejected.
7. `openWhatsAppComposer()` builds
   `https://wa.me/<digits>?text=<encoded>` and calls `Linking.openURL()`.
8. After the call resolves, `executeWhatsAppActions()` reports
   `operation: "whatsapp_composer_opened"` with `recipient_selection` and
   `send_method: "click_to_chat"`.

### Semantics

- `succeeded` means the composer opened, not that a message was sent.
- The UI says "Message ready in WhatsApp. Please review and press Send."
- No delivery or read receipts are claimed.
- Cancelling the picker leaves the action pending and allows a retry.

### Privacy

- Contacts are never uploaded to FastAPI.
- Phone numbers and message bodies are never included in execution results.
- The full address book is never scanned or persisted.
- `WRITE_CONTACTS` is blocked in `app.json`.

### Web fallback

- `whatsappContactResolver.web.ts` never imports `expo-contacts`.
- The UI offers `https://wa.me/?text=<encoded>` so the user chooses the
  recipient inside WhatsApp.
- Success is recorded only after `Linking.openURL()` resolves.

## Reproducible Linux builds

`package-lock.json` is generated on Windows during development. npm lockfiles
can omit Linux-only optional binaries (for example
`@rollup/rollup-linux-x64-gnu` and `lightningcss-linux-x64-gnu`), which breaks
`npm ci` inside `node:24-alpine`.

If the Docker build fails with a missing native module, regenerate the lockfile
inside Linux:

```bash
docker run --rm -v "$PWD/mobile:/app" -w /app node:24-alpine \
  npm install --package-lock-only --no-audit --no-fund
```

Then rebuild. Do not "fix" this by ignoring install errors.

## PWA delivery

- `mobile/public/manifest.json` — installable manifest (standalone, icons,
  theme/background colors, scope `/`).
- `mobile/public/index.html` — HTML shell with manifest link, Apple metadata and
  viewport; Expo injects the hashed bundle.
- `mobile/public/sw.js` — minimal service worker: network-first navigation,
  stale-while-revalidate assets, **no caching** of `/api/`, transcription, audio
  or results, and old caches deleted on activate.
- `mobile/src/pwa/registerServiceWorker.ts` — registers the worker only in a
  secure context.
- `mobile/nginx.conf` — `manifest.json` as `application/manifest+json`, `sw.js`
  with `no-store` and `Service-Worker-Allowed: /`, `/api/` proxy with a 60 s read
  timeout for transcription.

## Web execution behavior

- **WhatsApp:** `wa.me` click-to-chat opens the composer with the message
  prefilled. The user presses Send. EldenOS records only that the composer
  opened.
- **Calendar:** the web build cannot write to the device calendar. It offers a
  Google Calendar draft link; the action stays `awaiting_device_execution` until
  the user completes it in Google Calendar.
- **Reminders:** the web build cannot schedule reliable background
  notifications. Reminders stay `awaiting_device_execution`. A page-only timer
  is not presented as a reliable reminder.
- **Spoken feedback:** Expo Speech uses the browser Web Speech API when
  available; the written summary is always shown.

## Extension points for the next milestones

- `backend/app/services/llm.py` — optional structured-output LLM adapter with
  deterministic fallback.
- `mobile/src/services/` — additional device integrations, each with a web stub
  and unit tests.

## Voice input and spoken feedback

EldenOS is voice-first in both directions.

### Voice input: in-app microphone + Wispr Flow API

The PWA records audio in the browser and sends it to the backend, which calls
Wispr. There is no external dictation app.

```
Microphone button (VoiceInput.tsx)
   │  navigator.mediaDevices.getUserMedia + MediaRecorder
   ▼
browserRecorder.web.ts
   │  Blob (WebM/MP4)
   ▼
audioConversion.ts
   │  AudioContext.decodeAudioData → downmix mono → resample 16 kHz
   │  → Int16 PCM → WAV header → base64
   ▼
POST /api/v1/transcription/wispr   (same origin through Nginx)
   │
   ▼
backend/app/api/routes/transcription.py
   │  Pydantic validation (base64, WAV magic, size limits)
   ▼
backend/app/services/wispr.py
   │  POST https://platform-api.wisprflow.ai/api/v1/dash/api
   │  Authorization: Bearer <WISPR_FLOW_API_KEY>
   ▼
{"text", "detected_language", "id"}
   │
   ▼
useVoiceInput.ts → mergeTranscript() → existing instruction input
   │
   ▼
Prepare my plan → parse → review → confirm → execute  (unchanged)
```

Key properties:

- The API key lives only in backend settings (`WISPR_FLOW_API_KEY`). It is never
  sent to the browser and never logged.
- The transcript is inserted, never auto-parsed or auto-executed.
- Recording is capped at 60 seconds; tracks are stopped on stop, cancel, unmount
  and error; audio contexts are closed.
- Base64 conversion is chunked to avoid call-stack overflow.
- Without a key the endpoint returns `503 {"code":"wispr_not_configured"}`; the
  UI explains it and never fabricates a transcript.

### Spoken feedback: Expo Speech (in-app)

- `mobile/src/services/speechService.ts` wraps `expo-speech`:
  - `speakText(text, language)` — stops any current utterance, selects a voice,
    and speaks at a calm rate (`0.9`).
  - `stopSpeaking()` — interrupts the current utterance.
  - `getAvailableSpeechVoices()` — returns the runtime voices, cached briefly.
  - `getSpeechAvailability(language)` / `isSpeechAvailable(language)` — report
    whether a matching voice exists.
- Voice selection (`selectVoice`) scores runtime voices: exact `en-IN` / `hi-IN`
  first, then another regional variant of the same language, then a bare
  language tag. Voice identifiers are never hardcoded.
- A missing voice, a missing engine or a runtime error returns a result object
  instead of throwing. The written summary is always shown.

### Spoken summaries

`mobile/src/services/speechSummary.ts` builds every sentence from the actual
backend response:

- `buildPlanSpeech(draft, language)` — lists each parsed action with its real
  date and time. For an incomplete plan it speaks the clarification questions
  instead of claiming the plan is ready.
- `buildConfirmationSpeech(count, language)` — confirms approval without
  claiming completion.
- `buildExecutionSpeech(execution, language)` — announces only actions whose
  backend status is `succeeded`; failed and pending actions are described by
  their real state. The WhatsApp message body is never read aloud.

`mobile/src/hooks/useSpeech.ts` holds the language, status and availability
state. Speech only starts from a button press, never from an effect, so a React
rerender cannot restart or repeat an utterance. `SpeechControls.tsx` renders the
large **Listen** and **Stop speaking** controls, the English/Hindi selector and
the written copy of the summary.

### Browser versus Android

- Android: `expo-speech` uses the device TTS engine; installed voices vary by
  device and language pack.
- Web: `expo-speech` uses the browser Web Speech API when available; otherwise
  the written summary remains.
- Speech is never required for the app to start or for any action to work.

## EAS standalone Android APK

- `mobile/eas.json` defines:
  - `development` — dev client, internal distribution, APK.
  - `preview` — standalone APK, internal distribution, `environment: "preview"`.
  - `production` — default.
- `EXPO_PUBLIC_API_URL` is bundled at build time. For the LAN demo it is set as a
  plaintext Expo environment variable for the `preview` environment:
  `eas env:set --name EXPO_PUBLIC_API_URL --value http://<LAN-IP>:8000 --environment preview --visibility plaintext`.
- `android.usesCleartextTraffic` is enabled because the demo backend is plain
  HTTP on the LAN. Production must use HTTPS.
- The APK reaches the backend through the laptop's LAN IP and host port 8000;
  the phone and laptop must be on the same network and Windows Firewall must
  allow inbound TCP 8000.
- EAS is not authenticated on this machine, so no APK has been built.
