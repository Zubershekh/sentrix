"""Configuration constants and runtime settings for SENTRIX Control Station."""

from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR / "data"
DB_PATH = Path(os.environ.get("SENTRIX_DB_PATH", str(DATA_DIR / "sentrix.db")))

_DEFAULT_HOST = (
    "0.0.0.0"
    if any(k in os.environ for k in ("PORT", "RENDER", "RAILWAY_ENVIRONMENT", "FLY_APP_NAME"))
    else "127.0.0.1"
)
HOST = os.environ.get("SENTRIX_HOST") or _DEFAULT_HOST
PORT = int(os.environ.get("SENTRIX_PORT") or os.environ.get("PORT") or "8080")

# Persist ephemeral secret across reloads in dev if provided, otherwise generate securely.
JWT_SECRET = os.environ.get("SENTRIX_JWT_SECRET") or secrets.token_hex(32)
JWT_ALGORITHM = "HS256"
SESSION_TIMEOUT_MINUTES = int(os.environ.get("SENTRIX_SESSION_TIMEOUT_MIN", "60"))

# Firmware-enforced safety boundaries (cannot be exceeded via UI or API)
FIRMWARE_VERSION = "v1.0.0-proto"
SOFTWARE_VERSION = "v1.0.0"
ROBOT_ID = "SENTRIX-01"

MAX_FIRMWARE_PWM = 60
MIN_FIRMWARE_PWM = 10
MIN_LEASE_MS = 150
MAX_LEASE_MS = 500
DEFAULT_LEASE_MS = 300
DEFAULT_SPEED_LIMIT = 40
DEFAULT_STALE_THRESHOLD_S = 5
LOG_RETENTION_LIMIT = 1000

VALID_MODES = (
    "Standby",
    "Manual Control",
    "Surveillance",
    "Monitoring",
    "Assisted",
    "Emergency",
)

ROLES = ("Admin", "Operator", "Viewer")
