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

6. If the app shows **"One step to connect."**, `EXPO_PUBLIC_API_URL` is missing
   or the app was not restarted after changing it. `EXPO_PUBLIC_*` values are
   inlined at bundle time, so restart Expo (and use `npx expo start --clear` if
   needed).

7. If the phone cannot reach the backend, allow inbound TCP port `8000` through
   the Windows firewall for private networks.

> `EXPO_PUBLIC_*` values are bundled into the client. Never put secrets there.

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
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── app/
│   │   ├── main.py
│   │   ├── core/config.py
│   │   ├── db/session.py
│   │   └── api/routes/health.py
│   └── tests/test_health.py
└── mobile/
    ├── Dockerfile
    ├── nginx.conf
    ├── App.tsx
    ├── app.json
    ├── .env.example
    ├── src/api/client.ts
    ├── src/theme.ts
    └── assets/
```

## What works in this milestone

- `docker compose up --build` starts PostgreSQL, FastAPI and the Nginx-served
  Expo Web app.
- `GET /health` runs a real `SELECT 1` and returns `503` when PostgreSQL is
  unavailable.
- `GET /api/v1/ping` returns backend and database status for the UI.
- The web UI implements loading, connected, degraded, error and unconfigured
  states, with a retry action.
- The Android app is designed to show a clear configuration message when
  `EXPO_PUBLIC_API_URL` is missing (not yet verified on a physical device).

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

## Not implemented yet

- Voice capture and Wispr Flow dictation flow.
- Natural-language parsing and multi-task planning.
- Clarification questions and confirmation screens.
- Reminders, calendar and WhatsApp actions.
- LLM integration (the `LLM_ENABLED` / `OPENAI_API_KEY` settings are reserved).
- Database models and Alembic migrations.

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
