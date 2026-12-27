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
