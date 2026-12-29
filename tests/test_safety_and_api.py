"""End-to-end safety, RBAC, WebSocket protocol, and API tests for SENTRIX Control Station."""

from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path

from aiohttp.test_utils import AioHTTPTestCase

from server.app import create_app


class SentrixSafetyAndApiTests(AioHTTPTestCase):
    async def get_application(self):
        self._tmp_dir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmp_dir.name) / "test_sentrix.db"
        return create_app(db_path=db_path)

    async def tearDownAsync(self) -> None:
        await super().tearDownAsync()
        self._tmp_dir.cleanup()

    async def _login(self, username: str, password: str) -> str:
        resp = await self.client.post("/api/auth/login", json={"username": username, "password": password})
        self.assertEqual(resp.status, 200)
        data = await resp.json()
        return data["token"]

    async def test_unauthenticated_blocked_and_safe_boot_state(self) -> None:
        health = await self.client.get("/healthz")
        self.assertEqual(health.status, 200)
        self.assertEqual((await health.json())["status"], "ok")

        resp = await self.client.get("/api/state")
        self.assertEqual(resp.status, 401)

        token = await self._login("operator01", "SentrixOp!2027")
        state_resp = await self.client.get("/api/state", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(state_resp.status, 200)
        payload = await state_resp.json()
        st = payload["state"]

        # Safe startup rules (PDF §5)
        self.assertEqual(st["mode"], "Standby")
        self.assertFalse(st["estop_latched"])
        self.assertFalse(st["movement_enabled"])
        self.assertEqual(st["motion"]["pwm_pct"], 0)

        # Hardware-aware unavailable checks (PDF §6)
        self.assertIsNone(st["motion"]["rpm"])
        self.assertIsNone(st["motion"]["motor_temp_c"])
        self.assertIsNone(st["sensors"]["current_a"])
        self.assertFalse(st["sensors"]["gps_fix"])
        self.assertEqual(st["subsystems"]["camera"]["status"], "Unavailable")

    async def test_viewer_rbac_restrictions(self) -> None:
        viewer_tok = await self._login("viewer01", "SentrixView!2027")
        headers = {"Authorization": f"Bearer {viewer_tok}"}

        # Viewer can read state and logs
        self.assertEqual((await self.client.get("/api/state", headers=headers)).status, 200)
        self.assertEqual((await self.client.get("/api/logs", headers=headers)).status, 200)

        # Viewer cannot change mode, trigger motor test, or edit settings
        self.assertEqual(
            (await self.client.post("/api/control/mode", headers=headers, json={"mode": "Manual Control"})).status,
            403,
        )
        self.assertEqual(
            (await self.client.post("/api/control/motor-test", headers=headers, json={"motor_id": "M1", "pwm": 20})).status,
            403,
        )
        self.assertEqual(
            (await self.client.put("/api/settings", headers=headers, json={"speed_limit_pwm": 25})).status,
            403,
        )

    async def test_ws_deadman_lease_estop_and_no_replay(self) -> None:
        op_tok = await self._login("operator01", "SentrixOp!2027")
        headers = {"Authorization": f"Bearer {op_tok}"}

        # Shorten lease to 150ms for fast deterministic watchdog test
        upd = await self.client.put("/api/settings", headers=headers, json={"command_lease_ms": 150, "speed_limit_pwm": 45})
        self.assertEqual(upd.status, 200)

        async with self.client.ws_connect("/ws", headers=headers) as ws:
            welcome = json.loads((await ws.receive()).data)
            self.assertEqual(welcome["type"], "welcome")
            self.assertEqual(welcome["state"]["mode"], "Standby")

            # Movement rejected while in Standby
            await ws.send_json({"type": "control.move", "seq": 1, "reqId": "r1", "direction": "FORWARD", "speed": 30})
            ack1 = await self._recv_ack(ws, "r1")
            self.assertFalse(ack1["ok"])
            self.assertEqual(ack1["state"]["motion"]["pwm_pct"], 0)

            # Switch to Manual Control
            await ws.send_json({"type": "mode.set", "seq": 2, "reqId": "r2", "mode": "Manual Control"})
            ack2 = await self._recv_ack(ws, "r2")
            self.assertTrue(ack2["ok"])
            self.assertEqual(ack2["state"]["mode"], "Manual Control")

            # Send move with excessive speed (99%) -> clamped to configured speed_limit_pwm (45%)
            await ws.send_json({"type": "control.move", "seq": 3, "reqId": "r3", "direction": "FORWARD", "speed": 99})
            ack3 = await self._recv_ack(ws, "r3")
            self.assertTrue(ack3["ok"])
            self.assertEqual(ack3["state"]["motion"]["pwm_pct"], 45)
            self.assertEqual(ack3["state"]["motion"]["direction"], "FORWARD")

            # Replay old seq=2 -> must be rejected
            await ws.send_json({"type": "control.move", "seq": 2, "reqId": "r4", "direction": "REVERSE", "speed": 20})
            ack4 = await self._recv_ack(ws, "r4")
            self.assertFalse(ack4["ok"])

            # Wait past 150ms lease -> watchdog stops motors automatically
            await asyncio.sleep(0.28)
            st_after = await (await self.client.get("/api/state", headers=headers)).json()
            self.assertEqual(st_after["state"]["motion"]["pwm_pct"], 0)
            self.assertEqual(st_after["state"]["motion"]["direction"], "STOP")

            # Trigger E-Stop -> mode becomes Emergency, movement blocked until deliberate reset
            await ws.send_json({"type": "safety.estop", "seq": 4, "reqId": "r5"})
            ack5 = await self._recv_ack(ws, "r5")
            self.assertTrue(ack5["ok"])
            self.assertTrue(ack5["state"]["estop_latched"])
            self.assertEqual(ack5["state"]["mode"], "Emergency")

            await ws.send_json({"type": "mode.set", "seq": 5, "reqId": "r6", "mode": "Manual Control"})
            ack6 = await self._recv_ack(ws, "r6")
            self.assertFalse(ack6["ok"])

            await ws.send_json({"type": "safety.reset", "seq": 6, "reqId": "r7"})
            ack7 = await self._recv_ack(ws, "r7")
            self.assertTrue(ack7["ok"])
            self.assertFalse(ack7["state"]["estop_latched"])
            self.assertEqual(ack7["state"]["mode"], "Standby")

        # After WS disconnect, rover must remain safely in Standby with 0% PWM
        st_final = await (await self.client.get("/api/state", headers=headers)).json()
        self.assertEqual(st_final["state"]["mode"], "Standby")
        self.assertEqual(st_final["state"]["motion"]["pwm_pct"], 0)

    async def test_single_active_controller_lock_and_admin_handoff(self) -> None:
        op_tok = await self._login("operator01", "SentrixOp!2027")
        admin_tok = await self._login("admin", "SentrixAdmin!2027")

        r1 = await self.client.post("/api/control/lock", headers={"Authorization": f"Bearer {op_tok}"}, json={"action": "claim"})
        self.assertEqual(r1.status, 200)

        # Second controller without force fails with 409
        r2 = await self.client.post("/api/control/lock", headers={"Authorization": f"Bearer {admin_tok}"}, json={"action": "claim"})
        self.assertEqual(r2.status, 409)

        # Admin force handoff succeeds
        r3 = await self.client.post(
            "/api/control/lock", headers={"Authorization": f"Bearer {admin_tok}"}, json={"action": "claim", "force": True}
        )
        self.assertEqual(r3.status, 200)
        data = await r3.json()
        self.assertEqual(data["state"]["controller_lock"]["owner"], "admin")

    async def test_missions_alerts_logs_csv_and_motor_test(self) -> None:
        op_tok = await self._login("operator01", "SentrixOp!2027")
        headers = {"Authorization": f"Bearer {op_tok}"}

        # Start mission, run safe bench test in Standby, export CSV (no password hashes leaked)
        m_res = await self.client.post("/api/missions/start", headers=headers, json={"name": "Integration Run"})
        self.assertEqual(m_res.status, 200)

        mt_res = await self.client.post("/api/control/motor-test", headers=headers, json={"motor_id": "M1", "pwm": 20})
        self.assertEqual(mt_res.status, 200)

        csv_res = await self.client.get("/api/logs/export.csv", headers=headers)
        self.assertEqual(csv_res.status, 200)
        csv_text = await csv_res.text()
        self.assertIn("timestamp_utc", csv_text)
        self.assertNotIn("pbkdf2_sha256", csv_text)

    async def _recv_ack(self, ws, req_id: str) -> dict:
        for _ in range(15):
            msg = json.loads((await ws.receive()).data)
            if msg.get("type") == "ack" and msg.get("reqId") == req_id:
                return msg
        self.fail(f"Did not receive ack for reqId={req_id}")
