"""WebSocket hub for real-time telemetry, control leases, and command acknowledgements."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from aiohttp import WSMsgType, web

from .auth import extract_token, verify_session_token
from .db import Database, utc_now_iso
from .rover import SimulatedRover


class WebSocketHub:
    """Manages authenticated WebSocket clients, broadcasts telemetry, and routes control frames."""

    def __init__(self, db: Database, rover: SimulatedRover) -> None:
        self.db = db
        self.rover = rover
        self.clients: dict[web.WebSocketResponse, dict[str, Any]] = {}
        self._bg_tasks: list[asyncio.Task[Any]] = []

    async def start_background_loops(self) -> None:
        self._bg_tasks.append(asyncio.create_task(self._watchdog_loop()))
        self._bg_tasks.append(asyncio.create_task(self._telemetry_loop()))

    async def stop_background_loops(self) -> None:
        for t in self._bg_tasks:
            t.cancel()
        await asyncio.gather(*self._bg_tasks, return_exceptions=True)
        self._bg_tasks.clear()
        for ws in list(self.clients.keys()):
            await ws.close()
        self.clients.clear()

    async def _watchdog_loop(self) -> None:
        while True:
            await asyncio.sleep(0.05)
            expired = self.rover.check_lease_watchdog()
            if expired:
                await self.broadcast_state()

    async def _telemetry_loop(self) -> None:
        while True:
            await asyncio.sleep(0.5)
            snap = self.rover.step_telemetry()
            await self.broadcast_json({"type": "telemetry", "timestamp": utc_now_iso(), "state": snap})

    async def broadcast_state(self) -> None:
        snap = self.rover.snapshot()
        await self.broadcast_json({"type": "state", "timestamp": utc_now_iso(), "state": snap})

    async def broadcast_json(self, payload: dict[str, Any]) -> None:
        if not self.clients:
            return
        raw = json.dumps(payload, separators=(",", ":"))
        dead: list[web.WebSocketResponse] = []
        for ws in list(self.clients.keys()):
            if ws.closed:
                dead.append(ws)
                continue
            try:
                await ws.send_str(raw)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.pop(ws, None)

    async def handle_ws(self, request: web.Request) -> web.StreamResponse:
        token = extract_token(request) or request.query.get("token")
        session = verify_session_token(self.db, token)
        if not session:
            raise web.HTTPUnauthorized(reason="Valid session required for WebSocket channel")

        ws = web.WebSocketResponse(heartbeat=15.0)
        await ws.prepare(request)
        self.clients[ws] = session

        # Safe reconnect: send current snapshot immediately (never replay prior movement commands)
        await ws.send_str(
            json.dumps(
                {
                    "type": "welcome",
                    "timestamp": utc_now_iso(),
                    "user": {
                        "username": session["username"],
                        "display_name": session["display_name"],
                        "role": session["role"],
                        "session_id": session["session_id"],
                    },
                    "state": self.rover.snapshot(),
                },
                separators=(",", ":"),
            )
        )

        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    await self._dispatch_message(ws, session, msg.data)
                elif msg.type == WSMsgType.ERROR:
                    break
        finally:
            self.clients.pop(ws, None)
            self.rover.handle_disconnect(session["session_id"], session["username"])
            await self.broadcast_state()

        return ws

    async def _dispatch_message(
        self, ws: web.WebSocketResponse, session: dict[str, Any], raw: str
    ) -> None:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            await ws.send_str(
                json.dumps({"type": "ack", "ok": False, "message": "Invalid JSON", "timestamp": utc_now_iso()})
            )
            return

        msg_type = str(data.get("type", ""))
        req_id = str(data.get("reqId", ""))
        seq = data.get("seq")
        sid = session["session_id"]
        uname = session["username"]
        role = session["role"]

        ok = True
        message = "OK"

        if msg_type == "system.ping":
            await ws.send_str(
                json.dumps({"type": "pong", "reqId": req_id, "timestamp": utc_now_iso()})
            )
            return
        elif msg_type == "control.move":
            direction = str(data.get("direction", "STOP"))
            speed = int(data.get("speed", 20))
            ok, message, _ = self.rover.handle_move_command(
                direction, speed, sid, uname, role, req_id, seq if isinstance(seq, int) else None
            )
        elif msg_type == "control.stop":
            ok, message, _ = self.rover.handle_move_command(
                "STOP", 0, sid, uname, role, req_id, seq if isinstance(seq, int) else None
            )
        elif msg_type == "safety.estop":
            if role not in ("Admin", "Operator"):
                ok, message = False, "Viewer role cannot trigger software E-Stop."
            else:
                self.rover.trigger_estop(uname, req_id or "ws-estop")
                ok, message = True, "Emergency Stop latched."
        elif msg_type == "safety.reset":
            ok, message = self.rover.reset_estop(uname, role, req_id or "ws-reset")
        elif msg_type == "mode.set":
            ok, message = self.rover.set_mode(str(data.get("mode", "")), uname, role, req_id or "ws-mode")
        else:
            ok, message = False, f"Unsupported message type '{msg_type}'."

        snap = self.rover.snapshot()
        await ws.send_str(
            json.dumps(
                {
                    "type": "ack",
                    "reqId": req_id,
                    "ok": ok,
                    "message": message,
                    "timestamp": utc_now_iso(),
                    "state": snap,
                },
                separators=(",", ":"),
            )
        )
        await self.broadcast_state()
