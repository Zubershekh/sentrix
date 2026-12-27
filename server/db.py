"""SQLite database initialization, schema, and data access helpers for SENTRIX."""

from __future__ import annotations

import hashlib
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import (
    DB_PATH,
    DEFAULT_LEASE_MS,
    DEFAULT_SPEED_LIMIT,
    DEFAULT_STALE_THRESHOLD_S,
    LOG_RETENTION_LIMIT,
    ROBOT_ID,
)


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format with Z suffix."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def hash_password(password: str, salt: str | None = None) -> str:
    """Hash a password with PBKDF2-HMAC-SHA256 and a random salt."""
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    """Verify a password against a stored PBKDF2 hash."""
    try:
        scheme, salt, hex_digest = stored.split("$", 2)
        if scheme != "pbkdf2_sha256":
            return False
        candidate = hash_password(password, salt)
        return secrets.compare_digest(candidate, stored)
    except ValueError:
        return False


class Database:
    """Lightweight SQLite persistence wrapper for SENTRIX."""

    def __init__(self, db_path: Path | str = DB_PATH) -> None:
        self.db_path = Path(db_path)
        if str(self.db_path) != ":memory:":
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL;")
        self.conn.execute("PRAGMA foreign_keys=ON;")
        self._init_schema()
        self._seed_defaults()

    def close(self) -> None:
        """Close the database connection."""
        self.conn.close()

    def _init_schema(self) -> None:
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('Admin', 'Operator', 'Viewer')),
                password_hash TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                username TEXT NOT NULL,
                role TEXT NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS mission_sessions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                operator_username TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('Active', 'Paused', 'Ended')),
                started_at TEXT NOT NULL,
                ended_at TEXT,
                duration_s INTEGER NOT NULL DEFAULT 0,
                command_count INTEGER NOT NULL DEFAULT 0,
                alert_count INTEGER NOT NULL DEFAULT 0,
                notes TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                severity TEXT NOT NULL CHECK(severity IN ('Info', 'Warning', 'Critical')),
                source TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('Active', 'Acknowledged', 'Resolved')),
                session_id TEXT,
                created_at TEXT NOT NULL,
                acknowledged_by TEXT,
                acknowledged_at TEXT,
                resolved_at TEXT
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                category TEXT NOT NULL,
                source TEXT NOT NULL,
                severity TEXT NOT NULL CHECK(severity IN ('Info', 'Warning', 'Critical')),
                actor TEXT NOT NULL,
                session_id TEXT,
                description TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS telemetry_samples (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                voltage REAL NOT NULL,
                battery_pct INTEGER NOT NULL,
                ultrasonic_cm REAL,
                ir_triggered INTEGER,
                board_temp_c REAL,
                rssi_dbm INTEGER,
                latency_ms INTEGER,
                mode TEXT NOT NULL,
                session_id TEXT
            );

            CREATE TABLE IF NOT EXISTS ai_events (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                object_label TEXT NOT NULL,
                confidence REAL NOT NULL,
                source TEXT NOT NULL,
                session_id TEXT,
                snapshot_ref TEXT,
                is_demo INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_logs_ts ON audit_logs(id DESC);
            CREATE INDEX IF NOT EXISTS idx_telemetry_ts ON telemetry_samples(id DESC);
            """
        )
        self.conn.commit()

    def _seed_defaults(self) -> None:
        now = utc_now_iso()
        # Seed users if empty
        count = self.conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if count == 0:
            default_users = [
                ("admin", "Admin 01", "Admin", os.environ.get("SENTRIX_ADMIN_PW", "SentrixAdmin!2027")),
                ("operator01", "Operator 01", "Operator", os.environ.get("SENTRIX_OP_PW", "SentrixOp!2027")),
                ("viewer01", "Viewer 01", "Viewer", os.environ.get("SENTRIX_VIEW_PW", "SentrixView!2027")),
            ]
            for uname, dname, role, pw in default_users:
                self.conn.execute(
                    "INSERT INTO users (username, display_name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
                    (uname, dname, role, hash_password(pw), now),
                )

        # Seed default settings
        default_settings = {
            "robot_name": ROBOT_ID,
            "time_format": "ISO-8601 UTC",
            "speed_limit_pwm": str(DEFAULT_SPEED_LIMIT),
            "command_lease_ms": str(DEFAULT_LEASE_MS),
            "joystick_sensitivity": "Linear (1.0x)",
            "distance_unit": "cm",
            "stale_threshold_s": str(DEFAULT_STALE_THRESHOLD_S),
            "session_timeout_min": "60",
            "wifi_ssid": "SENTRIX-AP-LOCAL",
            "ws_reconnect_ms": "1500",
            "alert_low_battery_v": "11.1",
            "alert_critical_battery_v": "10.6",
        }
        for k, v in default_settings.items():
            self.conn.execute(
                "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)",
                (k, v, now),
            )

        # Seed initial hardware-honest alerts if empty
        if self.conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == 0:
            self.conn.executemany(
                """
                INSERT INTO alerts (id, title, message, severity, source, status, session_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                [
                    (
                        "ALT-001",
                        "Camera Hardware TBD",
                        "Live video stream unavailable until camera hardware and streaming service are configured.",
                        "Warning",
                        "camera-svc",
                        "Active",
                        now,
                    ),
                    (
                        "ALT-002",
                        "GPS Receiver Not Installed",
                        "Map & Navigation operating in hardware-required no-fix state.",
                        "Info",
                        "nav-gps",
                        "Active",
                        now,
                    ),
                ],
            )

        # Seed demo AI events (explicitly marked is_demo=1)
        if self.conn.execute("SELECT COUNT(*) FROM ai_events").fetchone()[0] == 0:
            self.conn.executemany(
                """
                INSERT INTO ai_events (id, timestamp, object_label, confidence, source, session_id, snapshot_ref, is_demo)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1)
                """,
                [
                    ("EVT-104", "2026-12-27T06:18:12Z", "Person (Sample)", 88.4, "Camera TBD", "SES-2027-04", None),
                    ("EVT-103", "2026-12-27T06:12:04Z", "Obstacle (Sample)", 79.1, "Camera TBD", "SES-2027-04", None),
                    ("EVT-102", "2026-12-27T04:29:51Z", "Motion Region (Sample)", 74.6, "Camera TBD", "SES-2027-03", None),
                    ("EVT-101", "2026-12-27T04:18:22Z", "Obstacle (Sample)", 81.0, "Camera TBD", "SES-2027-03", None),
                ],
            )

        # Seed past mission sessions for timeline/analytics context
        if self.conn.execute("SELECT COUNT(*) FROM mission_sessions").fetchone()[0] == 0:
            self.conn.executemany(
                """
                INSERT INTO mission_sessions (id, name, operator_username, status, started_at, ended_at, duration_s, command_count, alert_count, notes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        "SES-2027-04",
                        "TechExpo Bench Validation #4",
                        "operator01",
                        "Ended",
                        "2026-12-27T05:40:00Z",
                        "2026-12-27T06:22:18Z",
                        2538,
                        42,
                        2,
                        "Simulated telemetry & dead-man lease verification.",
                    ),
                    (
                        "SES-2027-03",
                        "TechExpo Bench Validation #3",
                        "operator01",
                        "Ended",
                        "2026-12-27T04:10:00Z",
                        "2026-12-27T04:45:00Z",
                        2100,
                        27,
                        1,
                        "Sensor threshold and standby boot validation.",
                    ),
                ],
            )

        # Seed baseline telemetry points for voltage trend chart
        if self.conn.execute("SELECT COUNT(*) FROM telemetry_samples").fetchone()[0] == 0:
            baseline = [
                ("2026-12-27T05:55:00Z", 12.2, 82, 145.0, 0, 34.2, -56, 12, "Standby", "SES-2027-04"),
                ("2026-12-27T06:00:00Z", 12.1, 79, 142.0, 0, 34.5, -57, 13, "Standby", "SES-2027-04"),
                ("2026-12-27T06:05:00Z", 12.0, 76, 138.0, 0, 34.8, -58, 14, "Standby", "SES-2027-04"),
                ("2026-12-27T06:10:00Z", 11.9, 73, 140.0, 0, 35.1, -58, 14, "Standby", "SES-2027-04"),
                ("2026-12-27T06:15:00Z", 11.8, 70, 136.0, 0, 35.2, -58, 14, "Standby", "SES-2027-04"),
            ]
            self.conn.executemany(
                """
                INSERT INTO telemetry_samples (timestamp, voltage, battery_pct, ultrasonic_cm, ir_triggered, board_temp_c, rssi_dbm, latency_ms, mode, session_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                baseline,
            )

        # Seed initial boot audit logs
        if self.conn.execute("SELECT COUNT(*) FROM audit_logs").fetchone()[0] == 0:
            self.conn.executemany(
                """
                INSERT INTO audit_logs (timestamp, category, source, severity, actor, session_id, description)
                VALUES (?, ?, ?, ?, ?, NULL, ?)
                """,
                [
                    (now, "mode", "esp32-core", "Info", "system", "Controller booted in safe Standby mode; movement disabled."),
                    (now, "diagnostics", "camera-svc", "Warning", "system", "Camera endpoint not configured; status set to Unavailable."),
                    (now, "diagnostics", "esp32-core", "Info", "system", "Telemetry channel initialized (Simulated ESP32 prototype)."),
                ],
            )
        self.conn.commit()

    # --- Generic helpers ---
    def get_settings(self) -> dict[str, str]:
        rows = self.conn.execute("SELECT key, value FROM settings").fetchall()
        return {r["key"]: r["value"] for r in rows}

    def update_settings(self, updates: dict[str, str]) -> dict[str, str]:
        now = utc_now_iso()
        for k, v in updates.items():
            self.conn.execute(
                """
                INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
                """,
                (k, str(v), now),
            )
        self.conn.commit()
        return self.get_settings()

    def add_log(
        self,
        category: str,
        source: str,
        severity: str,
        actor: str,
        description: str,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        ts = utc_now_iso()
        cur = self.conn.execute(
            """
            INSERT INTO audit_logs (timestamp, category, source, severity, actor, session_id, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (ts, category, source, severity, actor, session_id, description),
        )
        # Prune oldest beyond retention limit
        self.conn.execute(
            """
            DELETE FROM audit_logs WHERE id NOT IN (
                SELECT id FROM audit_logs ORDER BY id DESC LIMIT ?
            )
            """,
            (LOG_RETENTION_LIMIT,),
        )
        self.conn.commit()
        return {
            "id": cur.lastrowid,
            "timestamp": ts,
            "category": category,
            "source": source,
            "severity": severity,
            "actor": actor,
            "session_id": session_id,
            "description": description,
        }

    def list_logs(
        self,
        search: str = "",
        category: str = "all",
        source: str = "all",
        severity: str = "all",
        limit: int = 200,
    ) -> list[dict[str, Any]]:
        query = "SELECT * FROM audit_logs WHERE 1=1"
        params: list[Any] = []
        if category != "all":
            query += " AND category = ?"
            params.append(category)
        if source != "all":
            query += " AND source = ?"
            params.append(source)
        if severity != "all":
            query += " AND severity = ?"
            params.append(severity)
        if search:
            query += " AND (LOWER(description) LIKE ? OR LOWER(source) LIKE ? OR LOWER(actor) LIKE ?)"
            like = f"%{search.lower()}%"
            params.extend([like, like, like])
        query += " ORDER BY id DESC LIMIT ?"
        params.append(limit)
        rows = self.conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]

    def create_alert(
        self,
        title: str,
        message: str,
        severity: str,
        source: str,
        session_id: str | None = None,
    ) -> dict[str, Any]:
        aid = f"ALT-{secrets.token_hex(3).upper()}"
        ts = utc_now_iso()
        self.conn.execute(
            """
            INSERT INTO alerts (id, title, message, severity, source, status, session_id, created_at)
            VALUES (?, ?, ?, ?, ?, 'Active', ?, ?)
            """,
            (aid, title, message, severity, source, session_id, ts),
        )
        self.conn.commit()
        row = self.conn.execute("SELECT * FROM alerts WHERE id = ?", (aid,)).fetchone()
        return dict(row)

    def list_alerts(self, status: str = "all") -> list[dict[str, Any]]:
        if status == "all":
            rows = self.conn.execute("SELECT * FROM alerts ORDER BY created_at DESC").fetchall()
        else:
            rows = self.conn.execute(
                "SELECT * FROM alerts WHERE status = ? ORDER BY created_at DESC", (status,)
            ).fetchall()
        return [dict(r) for r in rows]

    def update_alert_status(self, alert_id: str, new_status: str, actor: str) -> dict[str, Any] | None:
        now = utc_now_iso()
        if new_status == "Acknowledged":
            self.conn.execute(
                "UPDATE alerts SET status='Acknowledged', acknowledged_by=?, acknowledged_at=? WHERE id=?",
                (actor, now, alert_id),
            )
        elif new_status == "Resolved":
            self.conn.execute(
                "UPDATE alerts SET status='Resolved', resolved_at=? WHERE id=?",
                (now, alert_id),
            )
        self.conn.commit()
        row = self.conn.execute("SELECT * FROM alerts WHERE id=?", (alert_id,)).fetchone()
        return dict(row) if row else None

    def record_telemetry(
        self,
        voltage: float,
        battery_pct: int,
        ultrasonic_cm: float,
        ir_triggered: bool,
        board_temp_c: float,
        rssi_dbm: int,
        latency_ms: int,
        mode: str,
        session_id: str | None,
    ) -> None:
        self.conn.execute(
            """
            INSERT INTO telemetry_samples (timestamp, voltage, battery_pct, ultrasonic_cm, ir_triggered, board_temp_c, rssi_dbm, latency_ms, mode, session_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (utc_now_iso(), voltage, battery_pct, ultrasonic_cm, int(ir_triggered), board_temp_c, rssi_dbm, latency_ms, mode, session_id),
        )
        self.conn.execute(
            "DELETE FROM telemetry_samples WHERE id NOT IN (SELECT id FROM telemetry_samples ORDER BY id DESC LIMIT 360)"
        )
        self.conn.commit()

    def get_telemetry_history(self, limit: int = 60) -> list[dict[str, Any]]:
        rows = self.conn.execute(
            "SELECT * FROM telemetry_samples ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
        return [dict(r) for r in reversed(rows)]

    def list_ai_events(self, search: str = "", label: str = "all", session_id: str = "all") -> list[dict[str, Any]]:
        query = "SELECT * FROM ai_events WHERE 1=1"
        params: list[Any] = []
        if label != "all":
            query += " AND object_label LIKE ?"
            params.append(f"%{label}%")
        if session_id != "all":
            query += " AND session_id = ?"
            params.append(session_id)
        if search:
            query += " AND (LOWER(object_label) LIKE ? OR LOWER(id) LIKE ?)"
            like = f"%{search.lower()}%"
            params.extend([like, like])
        query += " ORDER BY timestamp DESC"
        return [dict(r) for r in self.conn.execute(query, params).fetchall()]

    def list_mission_sessions(self) -> list[dict[str, Any]]:
        rows = self.conn.execute("SELECT * FROM mission_sessions ORDER BY started_at DESC").fetchall()
        return [dict(r) for r in rows]

    def get_active_mission(self) -> dict[str, Any] | None:
        row = self.conn.execute(
            "SELECT * FROM mission_sessions WHERE status IN ('Active', 'Paused') ORDER BY started_at DESC LIMIT 1"
        ).fetchone()
        return dict(row) if row else None

    def start_mission(self, name: str, operator_username: str) -> dict[str, Any]:
        # End any dangling active mission first
        now = utc_now_iso()
        self.conn.execute(
            "UPDATE mission_sessions SET status='Ended', ended_at=? WHERE status IN ('Active', 'Paused')",
            (now,),
        )
        sid = f"SES-{datetime.now(timezone.utc).strftime('%Y-%m%d-%H%M%S')}"
        self.conn.execute(
            """
            INSERT INTO mission_sessions (id, name, operator_username, status, started_at, duration_s, command_count, alert_count, notes)
            VALUES (?, ?, ?, 'Active', ?, 0, 0, 0, '')
            """,
            (sid, name, operator_username, now),
        )
        self.conn.commit()
        return dict(self.conn.execute("SELECT * FROM mission_sessions WHERE id=?", (sid,)).fetchone())

    def update_mission_status(self, mission_id: str, status: str) -> dict[str, Any] | None:
        row = self.conn.execute("SELECT * FROM mission_sessions WHERE id=?", (mission_id,)).fetchone()
        if not row:
            return None
        now_dt = datetime.now(timezone.utc)
        started_dt = datetime.fromisoformat(row["started_at"].replace("Z", "+00:00"))
        elapsed = max(0, int((now_dt - started_dt).total_seconds()))
        if status == "Ended":
            self.conn.execute(
                "UPDATE mission_sessions SET status='Ended', ended_at=?, duration_s=? WHERE id=?",
                (utc_now_iso(), elapsed, mission_id),
            )
        else:
            self.conn.execute(
                "UPDATE mission_sessions SET status=?, duration_s=? WHERE id=?",
                (status, elapsed, mission_id),
            )
        self.conn.commit()
        return dict(self.conn.execute("SELECT * FROM mission_sessions WHERE id=?", (mission_id,)).fetchone())

    def increment_mission_counter(self, mission_id: str | None, field: str) -> None:
        if not mission_id or field not in ("command_count", "alert_count"):
            return
        self.conn.execute(f"UPDATE mission_sessions SET {field} = {field} + 1 WHERE id = ?", (mission_id,))
        self.conn.commit()
