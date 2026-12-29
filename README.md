# SENTRIX Control Station — TECHEXPO 2027

Unified rover operation, surveillance, telemetry, diagnostics, and user administration web application for **SENTRIX-01** (21 modules).

## Quick Start

```powershell
python run.py
```

Then open `http://127.0.0.1:8080`.

### Demo Accounts (Seeded on First Run)
- **Operator:** `operator01` / `SentrixOp!2027`
- **Admin:** `admin` / `SentrixAdmin!2027`
- **Viewer:** `viewer01` / `SentrixView!2027`

## Running Tests

```powershell
python -m unittest discover -s tests -v
```

## Architecture Highlights
- **Fast Zero-Build SPA:** Lightweight ES-module frontend (`static/`) + dedicated `sentrix.css` design system served directly over `aiohttp` with same-origin WebSocket (`/ws`).
- **Firmware-Style Safety Gate (`server/rover.py`):** Boots/reconnects in `Standby` (`0% PWM`), enforces `150–500 ms` dead-man movement lease, clamps speed limits (`≤ 60% PWM`), rejects replayed sequence IDs, enforces single-controller locking, and latches Emergency Stop until deliberate safe reset.
- **Hardware-Aware UI:** Explicitly marks absent hardware (`GPS`, `Encoders/RPM`, `Current/Power`, `Motor Temp`, `Camera`, `AI Service`) as `Unavailable` / `Not Installed` / `TBD` rather than fabricating metrics.

## Deployment (Render / Railway / Fly.io)
SENTRIX requires a persistent Python host (not serverless platforms like Vercel) because it runs an `aiohttp` WebSocket hub (`/ws`), continuous `asyncio` safety watchdog/telemetry loops, and SQLite (`data/sentrix.db`).

- **Render:** Connect the repo and deploy using [render.yaml](render.yaml) (Blueprint) or a Web Service with `pip install -r requirements.txt` and `python run.py` (health check: `/healthz`).
- **Railway:** Connect the repo; Railway uses `Procfile` / `Dockerfile` + `requirements.txt` and automatically sets `PORT`.
- **Fly.io:** Run `fly launch` (uses `Dockerfile`, internal port `8080`, health check `/healthz`) and `fly deploy`.
- **Environment variables:** `PORT` is read automatically (with `0.0.0.0` binding when `PORT` is set). Set `SENTRIX_JWT_SECRET` so sessions stay valid across restarts, and mount a persistent volume at `/app/data` (or set `SENTRIX_DB_PATH`) if you want SQLite logs/users/missions to persist across redeploys.
