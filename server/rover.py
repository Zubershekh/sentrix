"""Rover state machine and safety watchdog (Simulated ESP32 + Hardware Bridge interface)."""

from __future__ import annotations

import math
import time
from typing import Any, Callable

from .config import (
    DEFAULT_LEASE_MS,
    DEFAULT_SPEED_LIMIT,
    FIRMWARE_VERSION,
    MAX_FIRMWARE_PWM,
    MAX_LEASE_MS,
    MIN_FIRMWARE_PWM,
    MIN_LEASE_MS,
    ROBOT_ID,
    VALID_MODES,
)
from .db import Database, utc_now_iso

VALID_DIRECTIONS = ("STOP", "FORWARD", "REVERSE", "LEFT", "RIGHT")


class SimulatedRover:
    """
    Implements the ESP32 safety & control state machine:
    - Always boots/resets/reconnects into Standby with 0% PWM.
    - Dead-man movement lease: motors stop automatically on lease expiry or link loss.
    - E-Stop latches across all commands until deliberate safe reset by Operator/Admin.
    - Firmware-enforced speed bounds (10% - 60% PWM) and single active movement controller.
    - Hardware-aware flags: reports Unavailable for absent GPS, encoders, current/temp sensors, camera, AI.
    """

    def __init__(self, db: Database, on_event: Callable[[dict[str, Any]], None] | None = None) -> None:
        self.db = db
        self.on_event = on_event
        self.boot_monotonic = time.monotonic()

        # Core safety & control state
        self.mode: str = "Standby"
        self.estop_latched: bool = False
        self.movement_locked: bool = False
        self.controller_lock_owner: str | None = None
        self.controller_session_id: str | None = None

        # Motor state (6-motor chassis, L/R driven groups)
        self.commanded_direction: str = "STOP"
        self.commanded_pwm: int = 0
        self.left_pwm: int = 0
        self.right_pwm: int = 0
        self.motor_test_states: dict[str, int] = {f"M{i}": 0 for i in range(1, 7)}

        # Dead-man lease tracking
        self.lease_expires_mono: float = 0.0
        self.last_command: dict[str, Any] = {
            "type": "control.stop",
            "reqId": "boot-0000",
            "ack": "ACK OK",
            "timestamp": utc_now_iso(),
        }
        self.comm_errors: int = 0
        self.last_seq_by_session: dict[str, int] = {}

        # Simulated hardware telemetry (only for installed prototype sensors)
        self.voltage: float = 11.8
        self.battery_pct: int = 70
        self.ultrasonic_cm: float = 136.0
        self.ir_triggered: bool = False
        self.board_temp_c: float = 35.2
        self.rssi_dbm: int = -58
        self.latency_ms: int = 14
        self.last_telemetry_ts: str = utc_now_iso()
        self.last_telemetry_mono: float = time.monotonic()
        self._tick_count: int = 0

    def _settings_bounds(self) -> tuple[int, int, int]:
        s = self.db.get_settings()
        speed_limit = max(MIN_FIRMWARE_PWM, min(MAX_FIRMWARE_PWM, int(s.get("speed_limit_pwm", DEFAULT_SPEED_LIMIT))))
        lease_ms = max(MIN_LEASE_MS, min(MAX_LEASE_MS, int(s.get("command_lease_ms", DEFAULT_LEASE_MS))))
        stale_s = max(2, min(30, int(s.get("stale_threshold_s", 5))))
        return speed_limit, lease_ms, stale_s

    def _halt_motors(self, reason: str | None = None) -> None:
        self.commanded_direction = "STOP"
        self.commanded_pwm = 0
        self.left_pwm = 0
        self.right_pwm = 0
        for k in self.motor_test_states:
            self.motor_test_states[k] = 0
        self.lease_expires_mono = 0.0
        if reason:
            self.last_command = {
                "type": "control.stop",
                "reqId": f"auto-{int(time.time() * 1000) % 100000}",
                "ack": reason,
                "timestamp": utc_now_iso(),
            }

    def uptime_formatted(self) -> str:
        secs = int(time.monotonic() - self.boot_monotonic)
        h, rem = divmod(secs, 3600)
        m, s = divmod(rem, 60)
        return f"{h:02d}:{m:02d}:{s:02d}"

    def check_lease_watchdog(self) -> bool:
        """Called every 50 ms to halt motors immediately if dead-man lease expired."""
        if (self.commanded_pwm > 0 or any(v > 0 for v in self.motor_test_states.values())) and self.lease_expires_mono > 0:
            if time.monotonic() > self.lease_expires_mono:
                self._halt_motors("STOP (LEASE EXPIRED)")
                active_mission = self.db.get_active_mission()
                self.db.add_log(
                    "safety",
                    "esp32-core",
                    "Warning",
                    "watchdog",
                    "Movement halted automatically: dead-man control lease expired.",
                    active_mission["id"] if active_mission else None,
                )
                return True
        return False

    def step_telemetry(self) -> dict[str, Any]:
        """Advance simulated prototype sensors conservatively and persist periodic samples."""
        self._tick_count += 1
        t = time.monotonic() - self.boot_monotonic
        load_factor = 0.002 if self.commanded_pwm > 0 else 0.0002
        self.voltage = round(max(10.5, 11.85 - (t * 0.00008) - (load_factor * 4) + 0.04 * math.sin(t / 7.0)), 2)
        self.battery_pct = max(0, min(100, int(round((self.voltage - 10.5) / (12.6 - 10.5) * 100))))
        self.ultrasonic_cm = round(max(12.0, 136.0 + 18.0 * math.sin(t / 5.0) - (8.0 if self.commanded_direction == "FORWARD" else 0.0)), 1)
        self.ir_triggered = self.ultrasonic_cm < 25.0
        self.board_temp_c = round(35.0 + (1.2 if self.commanded_pwm > 0 else 0.2) + 0.3 * math.sin(t / 11.0), 1)
        self.rssi_dbm = int(round(-58 + 2 * math.sin(t / 9.0)))
        self.latency_ms = int(round(13 + 3 * abs(math.sin(t / 4.0))))
        self.last_telemetry_ts = utc_now_iso()
        self.last_telemetry_mono = time.monotonic()

        if self._tick_count % 20 == 0:
            active_mission = self.db.get_active_mission()
            self.db.record_telemetry(
                self.voltage,
                self.battery_pct,
                self.ultrasonic_cm,
                self.ir_triggered,
                self.board_temp_c,
                self.rssi_dbm,
                self.latency_ms,
                self.mode,
                active_mission["id"] if active_mission else None,
            )
        return self.snapshot()

    def snapshot(self) -> dict[str, Any]:
        """Return full hardware-aware rover state snapshot."""
        speed_limit, lease_ms, stale_s = self._settings_bounds()
        age_s = round(time.monotonic() - self.last_telemetry_mono, 2)
        data_quality = "Stale" if age_s > stale_s else "Simulated"
        active_mission = self.db.get_active_mission()
        active_alerts = self.db.list_alerts("Active")

        return {
            "robot_id": ROBOT_ID,
            "firmware_version": FIRMWARE_VERSION,
            "connection_state": "Online (Simulated)",
            "transport_mode": "Simulated",
            "data_quality": data_quality,
            "uptime": self.uptime_formatted(),
            "last_sync": self.last_telemetry_ts,
            "telemetry_age_s": age_s,
            "mode": self.mode,
            "estop_latched": self.estop_latched,
            "movement_locked": self.movement_locked,
            "movement_enabled": (
                not self.estop_latched
                and not self.movement_locked
                and self.mode in ("Manual Control", "Assisted")
            ),
            "controller_lock": {
                "owner": self.controller_lock_owner,
                "session_id": self.controller_session_id,
            },
            "bounds": {
                "speed_limit_pwm": speed_limit,
                "firmware_max_pwm": MAX_FIRMWARE_PWM,
                "lease_ms": lease_ms,
                "stale_threshold_s": stale_s,
            },
            "motion": {
                "direction": self.commanded_direction,
                "pwm_pct": self.commanded_pwm,
                "left_pwm": self.left_pwm,
                "right_pwm": self.right_pwm,
                "lease_active": time.monotonic() <= self.lease_expires_mono,
                "motor_tests": dict(self.motor_test_states),
                "rpm": None,  # Unavailable (No Encoder)
                "motor_temp_c": None,  # Unavailable (No Temp Sensor)
                "driver_status": "Ready (Simulated)" if not self.estop_latched else "Inhibited (E-Stop)",
            },
            "sensors": {
                "ultrasonic_cm": self.ultrasonic_cm,
                "ir_triggered": self.ir_triggered,
                "board_temp_c": self.board_temp_c,
                "voltage_v": self.voltage,
                "battery_pct": self.battery_pct,
                # Hardware-dependent unavailable fields
                "current_a": None,
                "power_w": None,
                "charging_state": None,
                "battery_health": None,
                "runtime_est_min": None,
                "gps_fix": False,
                "latitude": None,
                "longitude": None,
            },
            "network": {
                "wifi_ssid": self.db.get_settings().get("wifi_ssid", "SENTRIX-AP-LOCAL"),
                "ip_address": "192.168.4.12",
                "rssi_dbm": self.rssi_dbm,
                "latency_ms": self.latency_ms,
                "comm_errors": self.comm_errors,
            },
            "subsystems": {
                "camera": {"status": "Unavailable", "detail": "Hardware TBD"},
                "ai_service": {"status": "Offline", "detail": "Companion PC TBD"},
                "gps": {"status": "Unavailable", "detail": "GPS Receiver Required"},
                "cpu_memory": {"status": "Unavailable", "detail": "Not exposed by ESP32"},
            },
            "last_command": self.last_command,
            "active_mission": active_mission,
            "active_alert_count": len(active_alerts),
        }

    # --- Safety & Control Actions ---
    def handle_disconnect(self, session_id: str, username: str) -> None:
        """Stop motors immediately and release controller lock if active controller disconnected."""
        if self.controller_session_id == session_id:
            self._halt_motors("STOP (WS DISCONNECTED)")
            self.controller_lock_owner = None
            self.controller_session_id = None
            # Safety rule: return to Standby on connection loss so reconnect never resumes movement
            if not self.estop_latched and self.mode in ("Manual Control", "Assisted"):
                self.mode = "Standby"
            active_mission = self.db.get_active_mission()
            self.db.add_log(
                "connection",
                "ws-transport",
                "Warning",
                username,
                f"Active controller '{username}' disconnected; motors stopped and mode reset to Standby.",
                active_mission["id"] if active_mission else None,
            )

    def claim_control(self, session_id: str, username: str, role: str, force: bool = False) -> tuple[bool, str]:
        if role not in ("Admin", "Operator"):
            return False, "Viewer role cannot claim movement control."
        if self.controller_session_id and self.controller_session_id != session_id:
            if not (force and role == "Admin"):
                return False, f"Control lock held by '{self.controller_lock_owner}'."
        self.controller_session_id = session_id
        self.controller_lock_owner = username
        self.db.add_log("security", "auth-guard", "Info", username, f"Movement control lock acquired by {username}.")
        return True, f"Control lock acquired by {username}."

    def release_control(self, session_id: str, username: str, role: str) -> tuple[bool, str]:
        if not self.controller_session_id:
            return True, "No active control lock."
        if self.controller_session_id != session_id and role != "Admin":
            return False, f"Only '{self.controller_lock_owner}' or an Admin can release control."
        self._halt_motors("STOP (LOCK RELEASED)")
        prev = self.controller_lock_owner
        self.controller_session_id = None
        self.controller_lock_owner = None
        self.db.add_log("security", "auth-guard", "Info", username, f"Movement control lock released (was {prev}).")
        return True, "Movement control lock released."

    def set_movement_lock(self, locked: bool, session_id: str, username: str, role: str) -> tuple[bool, str]:
        if role not in ("Admin", "Operator"):
            return False, "Insufficient permissions."
        if self.controller_session_id and self.controller_session_id != session_id and role != "Admin":
            return False, f"Control held by '{self.controller_lock_owner}'."
        self.movement_locked = locked
        if locked:
            self._halt_motors("STOP (MOVEMENT LOCKED)")
        self.db.add_log("safety", "esp32-core", "Info", username, f"Movement lock set to {'LOCKED' if locked else 'UNLOCKED'}.")
        return True, f"Movement {'locked' if locked else 'unlocked'}."

    def trigger_estop(self, username: str, req_id: str = "estop") -> dict[str, Any]:
        self.estop_latched = True
        self.mode = "Emergency"
        self._halt_motors("E-STOP LATCHED")
        self.last_command = {
            "type": "safety.estop",
            "reqId": req_id,
            "ack": "E-STOP LATCHED",
            "timestamp": utc_now_iso(),
        }
        active_mission = self.db.get_active_mission()
        self.db.add_log(
            "safety",
            "esp32-core",
            "Critical",
            username,
            "EMERGENCY STOP latched; all motors halted and controls locked.",
            active_mission["id"] if active_mission else None,
        )
        self.db.create_alert(
            "Emergency Stop Latched",
            f"Triggered by {username}. Movement disabled until deliberate safe reset.",
            "Critical",
            "esp32-core",
            active_mission["id"] if active_mission else None,
        )
        self.db.increment_mission_counter(active_mission["id"] if active_mission else None, "alert_count")
        return self.last_command

    def reset_estop(self, username: str, role: str, req_id: str = "estop-reset") -> tuple[bool, str]:
        if role not in ("Admin", "Operator"):
            return False, "Viewer role cannot perform deliberate safe reset."
        self.estop_latched = False
        self.mode = "Standby"
        self._halt_motors("SAFE RESET -> STANDBY")
        self.last_command = {
            "type": "safety.reset",
            "reqId": req_id,
            "ack": "ACK OK (Standby)",
            "timestamp": utc_now_iso(),
        }
        active_mission = self.db.get_active_mission()
        self.db.add_log(
            "safety",
            "esp32-core",
            "Info",
            username,
            "Deliberate safe reset completed; rover placed in Standby (0% PWM).",
            active_mission["id"] if active_mission else None,
        )
        return True, "Deliberate safe reset complete; rover is in Standby."

    def set_mode(self, new_mode: str, username: str, role: str, req_id: str = "mode") -> tuple[bool, str]:
        if role not in ("Admin", "Operator"):
            return False, "Viewer role cannot change operating modes."
        if new_mode not in VALID_MODES:
            return False, f"Invalid mode '{new_mode}'."
        if self.estop_latched and new_mode != "Emergency":
            return False, "Cannot leave Emergency mode while E-Stop is latched."
        if new_mode == "Emergency":
            self.trigger_estop(username, req_id)
            return True, "Entered Emergency mode (E-Stop latched)."

        self.mode = new_mode
        if new_mode not in ("Manual Control", "Assisted"):
            self._halt_motors(f"STOP ({new_mode.upper()})")
        self.last_command = {
            "type": "mode.set",
            "reqId": req_id,
            "ack": f"ACK OK ({new_mode})",
            "timestamp": utc_now_iso(),
        }
        active_mission = self.db.get_active_mission()
        self.db.add_log(
            "mode",
            "esp32-core",
            "Info",
            username,
            f"Operating mode changed to {new_mode}.",
            active_mission["id"] if active_mission else None,
        )
        self.db.increment_mission_counter(active_mission["id"] if active_mission else None, "command_count")
        return True, f"Mode switched to {new_mode}."

    def handle_move_command(
        self,
        direction: str,
        speed: int,
        session_id: str,
        username: str,
        role: str,
        req_id: str,
        seq: int | None = None,
    ) -> tuple[bool, str, dict[str, Any]]:
        if role not in ("Admin", "Operator"):
            return False, "Viewer role cannot issue movement commands.", self.last_command
        if direction not in VALID_DIRECTIONS:
            return False, f"Unknown direction '{direction}'.", self.last_command

        # Reject stale/replayed sequence numbers within the same session
        if seq is not None:
            last_seq = self.last_seq_by_session.get(session_id, -1)
            if seq <= last_seq:
                self.comm_errors += 1
                return False, "Rejected stale/replayed command sequence.", self.last_command
            self.last_seq_by_session[session_id] = seq

        if direction == "STOP":
            self._halt_motors("ACK: control.stop")
            self.last_command = {
                "type": "control.stop",
                "reqId": req_id,
                "ack": "ACK OK (0% PWM)",
                "timestamp": utc_now_iso(),
            }
            return True, "Stopped.", self.last_command

        if self.estop_latched:
            return False, "Blocked: Emergency Stop is latched.", self.last_command
        if self.movement_locked:
            return False, "Blocked: Movement Lock is enabled.", self.last_command
        if self.mode not in ("Manual Control", "Assisted"):
            return False, f"Blocked: Mode '{self.mode}' does not permit movement.", self.last_command

        # Auto-claim lock if nobody holds it; reject if another operator holds it
        if self.controller_session_id and self.controller_session_id != session_id:
            return False, f"Blocked: Control lock held by '{self.controller_lock_owner}'.", self.last_command
        if not self.controller_session_id:
            self.controller_session_id = session_id
            self.controller_lock_owner = username

        speed_limit, lease_ms, _ = self._settings_bounds()
        bounded_pwm = max(MIN_FIRMWARE_PWM, min(speed_limit, int(speed)))

        self.commanded_direction = direction
        self.commanded_pwm = bounded_pwm
        if direction == "FORWARD":
            self.left_pwm = bounded_pwm
            self.right_pwm = bounded_pwm
        elif direction == "REVERSE":
            self.left_pwm = bounded_pwm
            self.right_pwm = bounded_pwm
        elif direction == "LEFT":
            self.left_pwm = max(0, bounded_pwm // 2)
            self.right_pwm = bounded_pwm
        elif direction == "RIGHT":
            self.left_pwm = bounded_pwm
            self.right_pwm = max(0, bounded_pwm // 2)

        self.lease_expires_mono = time.monotonic() + (lease_ms / 1000.0)
        self.last_command = {
            "type": "control.move",
            "reqId": req_id,
            "ack": f"ACK OK ({direction} {bounded_pwm}%)",
            "timestamp": utc_now_iso(),
        }
        active_mission = self.db.get_active_mission()
        self.db.increment_mission_counter(active_mission["id"] if active_mission else None, "command_count")
        return True, f"Moving {direction} at {bounded_pwm}% PWM.", self.last_command

    def test_single_motor(
        self, motor_id: str, pwm: int, session_id: str, username: str, role: str
    ) -> tuple[bool, str]:
        """Safe individual motor bench test (only allowed in Standby with E-Stop clear & unlocked)."""
        if role not in ("Admin", "Operator"):
            return False, "Viewer role cannot run motor tests."
        if motor_id not in self.motor_test_states:
            return False, f"Unknown motor '{motor_id}'."
        if self.estop_latched:
            return False, "Blocked: Emergency Stop is latched."
        if self.mode != "Standby":
            return False, "Individual motor test requires Standby mode."
        if self.controller_session_id and self.controller_session_id != session_id:
            return False, f"Blocked: Control held by '{self.controller_lock_owner}'."

        speed_limit, lease_ms, _ = self._settings_bounds()
        bounded = 0 if pwm <= 0 else max(MIN_FIRMWARE_PWM, min(min(speed_limit, 35), int(pwm)))
        for k in self.motor_test_states:
            self.motor_test_states[k] = 0
        self.motor_test_states[motor_id] = bounded
        self.lease_expires_mono = time.monotonic() + (lease_ms / 1000.0) if bounded > 0 else 0.0
        self.db.add_log(
            "command",
            "motor-ctrl",
            "Info",
            username,
            f"Bench test on {motor_id}: {bounded}% PWM (auto-expires with lease).",
        )
        return True, f"{motor_id} test set to {bounded}% PWM."

    def controlled_restart(self, username: str, role: str) -> tuple[bool, str]:
        if role != "Admin":
            return False, "Only Admin can execute controlled restart."
        self._halt_motors("CONTROLLED RESTART -> STANDBY")
        self.estop_latched = False
        self.mode = "Standby"
        self.boot_monotonic = time.monotonic()
        self.controller_lock_owner = None
        self.controller_session_id = None
        self.last_seq_by_session.clear()
        self.db.add_log("diagnostics", "esp32-core", "Warning", username, "Controlled controller restart executed; booted safely into Standby.")
        return True, "Controller restarted safely into Standby."
