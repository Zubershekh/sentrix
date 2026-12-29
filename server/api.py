"""REST API endpoints for SENTRIX Control Station."""

from __future__ import annotations

import csv
import io
from typing import Any

from aiohttp import web

from .auth import (
    COOKIE_NAME,
    authenticate_user,
    change_user_password,
    create_session_token,
    extract_token,
    require_auth,
    revoke_session,
    verify_session_token,
)
from .config import (
    FIRMWARE_VERSION,
    MAX_FIRMWARE_PWM,
    MAX_LEASE_MS,
    MIN_FIRMWARE_PWM,
    MIN_LEASE_MS,
    ROLES,
    SOFTWARE_VERSION,
)
from .db import Database, hash_password, utc_now_iso
from .rover import SimulatedRover
from .ws_hub import WebSocketHub


async def _json_body(request: web.Request) -> dict[str, Any]:
    try:
        data = await request.json()
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _is_https(request: web.Request) -> bool:
    forwarded_proto = request.headers.get("X-Forwarded-Proto", "").split(",")[0].strip().lower()
    return request.secure or forwarded_proto == "https"


async def handle_login(request: web.Request) -> web.Response:
    db: Database = request.app["db"]
    body = await _json_body(request)
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    user = authenticate_user(db, username, password)
    if not user:
        db.add_log("security", "auth-guard", "Warning", username or "anonymous", "Failed login attempt.")
        raise web.HTTPUnauthorized(reason="Invalid username or password")

    token, session_info = create_session_token(db, user)
    db.add_log("security", "auth-guard", "Info", user["username"], f"Session started (Role: {user['role']}).")
    resp = web.json_response({"ok": True, "user": session_info, "token": token})
    resp.set_cookie(COOKIE_NAME, token, httponly=True, samesite="Lax", secure=_is_https(request), path="/")
    return resp


async def handle_logout(request: web.Request) -> web.Response:
    db: Database = request.app["db"]
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    session = verify_session_token(db, extract_token(request))
    if session:
        rover.handle_disconnect(session["session_id"], session["username"])
        revoke_session(db, session["session_id"])
        db.add_log("security", "auth-guard", "Info", session["username"], "Operator signed out; session revoked.")
        await hub.broadcast_state()
    resp = web.json_response({"ok": True})
    resp.del_cookie(COOKIE_NAME, path="/", secure=_is_https(request))
    return resp


async def handle_me(request: web.Request) -> web.Response:
    session = require_auth(request)
    return web.json_response({"user": session})


async def handle_change_password(request: web.Request) -> web.Response:
    session = require_auth(request)
    db: Database = request.app["db"]
    body = await _json_body(request)
    new_pw = str(body.get("new_password", ""))
    if len(new_pw) < 8:
        raise web.HTTPBadRequest(reason="Password must be at least 8 characters")
    change_user_password(db, session["id"], new_pw)
    db.add_log("security", "auth-guard", "Info", session["username"], "Account password updated.")
    return web.json_response({"ok": True, "message": "Password updated."})


async def handle_list_users(request: web.Request) -> web.Response:
    require_auth(request, ("Admin",))
    db: Database = request.app["db"]
    rows = db.conn.execute(
        "SELECT id, username, display_name, role, active, created_at FROM users ORDER BY id ASC"
    ).fetchall()
    return web.json_response({"users": [dict(r) for r in rows]})


async def handle_create_user(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin",))
    db: Database = request.app["db"]
    body = await _json_body(request)
    username = str(body.get("username", "")).strip()
    display_name = str(body.get("display_name", username)).strip() or username
    role = str(body.get("role", "Viewer"))
    password = str(body.get("password", ""))
    if not username or role not in ROLES or len(password) < 8:
        raise web.HTTPBadRequest(reason="Provide username, valid role, and password (>= 8 chars)")
    try:
        db.conn.execute(
            "INSERT INTO users (username, display_name, role, password_hash, active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
            (username, display_name, role, hash_password(password), utc_now_iso()),
        )
        db.conn.commit()
    except Exception as exc:
        raise web.HTTPConflict(reason=f"Could not create user: {exc}") from exc
    db.add_log("security", "auth-guard", "Info", session["username"], f"Created user '{username}' with role {role}.")
    return web.json_response({"ok": True})


async def handle_update_user(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin",))
    db: Database = request.app["db"]
    uid = int(request.match_info["id"])
    body = await _json_body(request)
    if "role" in body and body["role"] in ROLES:
        db.conn.execute("UPDATE users SET role = ? WHERE id = ?", (body["role"], uid))
    if "active" in body:
        db.conn.execute("UPDATE users SET active = ? WHERE id = ?", (1 if body["active"] else 0, uid))
    db.conn.commit()
    db.add_log("security", "auth-guard", "Info", session["username"], f"Updated user ID {uid}.")
    return web.json_response({"ok": True})


async def handle_state(request: web.Request) -> web.Response:
    require_auth(request)
    rover: SimulatedRover = request.app["rover"]
    db: Database = request.app["db"]
    return web.json_response(
        {
            "state": rover.snapshot(),
            "telemetry_history": db.get_telemetry_history(60),
            "versions": {"firmware": FIRMWARE_VERSION, "software": SOFTWARE_VERSION},
        }
    )


async def handle_estop(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    ack = rover.trigger_estop(session["username"], "api-estop")
    await hub.broadcast_state()
    return web.json_response({"ok": True, "ack": ack, "state": rover.snapshot()})


async def handle_estop_reset(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    ok, msg = rover.reset_estop(session["username"], session["role"], "api-reset")
    await hub.broadcast_state()
    return web.json_response({"ok": ok, "message": msg, "state": rover.snapshot()}, status=200 if ok else 403)


async def handle_mode_set(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    body = await _json_body(request)
    ok, msg = rover.set_mode(str(body.get("mode", "")), session["username"], session["role"], "api-mode")
    await hub.broadcast_state()
    return web.json_response({"ok": ok, "message": msg, "state": rover.snapshot()}, status=200 if ok else 400)


async def handle_control_lock(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    body = await _json_body(request)
    action = str(body.get("action", "claim"))
    if action == "claim":
        ok, msg = rover.claim_control(
            session["session_id"], session["username"], session["role"], force=bool(body.get("force", False))
        )
    elif action == "release":
        ok, msg = rover.release_control(session["session_id"], session["username"], session["role"])
    elif action == "lock_movement":
        ok, msg = rover.set_movement_lock(
            bool(body.get("locked", True)), session["session_id"], session["username"], session["role"]
        )
    else:
        raise web.HTTPBadRequest(reason="Unknown control lock action")
    await hub.broadcast_state()
    return web.json_response({"ok": ok, "message": msg, "state": rover.snapshot()}, status=200 if ok else 409)


async def handle_motor_test(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    body = await _json_body(request)
    ok, msg = rover.test_single_motor(
        str(body.get("motor_id", "")),
        int(body.get("pwm", 0)),
        session["session_id"],
        session["username"],
        session["role"],
    )
    await hub.broadcast_state()
    return web.json_response({"ok": ok, "message": msg, "state": rover.snapshot()}, status=200 if ok else 400)


async def handle_system_restart(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin",))
    rover: SimulatedRover = request.app["rover"]
    hub: WebSocketHub = request.app["hub"]
    ok, msg = rover.controlled_restart(session["username"], session["role"])
    await hub.broadcast_state()
    return web.json_response({"ok": ok, "message": msg, "state": rover.snapshot()}, status=200 if ok else 403)


async def handle_list_missions(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    return web.json_response({"missions": db.list_mission_sessions()})


async def handle_start_mission(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    db: Database = request.app["db"]
    hub: WebSocketHub = request.app["hub"]
    body = await _json_body(request)
    name = str(body.get("name", "")).strip() or f"Mission {utc_now_iso()}"
    mission = db.start_mission(name, session["username"])
    db.add_log("mode", "mission-mgr", "Info", session["username"], f"Started mission session '{mission['name']}'.", mission["id"])
    await hub.broadcast_state()
    return web.json_response({"ok": True, "mission": mission})


async def handle_update_mission(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    db: Database = request.app["db"]
    hub: WebSocketHub = request.app["hub"]
    mid = request.match_info["id"]
    body = await _json_body(request)
    status = str(body.get("status", "Ended"))
    if status not in ("Active", "Paused", "Ended"):
        raise web.HTTPBadRequest(reason="Invalid mission status")
    mission = db.update_mission_status(mid, status)
    if not mission:
        raise web.HTTPNotFound(reason="Mission not found")
    db.add_log("mode", "mission-mgr", "Info", session["username"], f"Mission '{mid}' set to {status}.", mid)
    await hub.broadcast_state()
    return web.json_response({"ok": True, "mission": mission})


async def handle_list_alerts(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    status = request.query.get("status", "all")
    return web.json_response({"alerts": db.list_alerts(status)})


async def handle_alert_action(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    db: Database = request.app["db"]
    hub: WebSocketHub = request.app["hub"]
    aid = request.match_info["id"]
    action = request.match_info["action"]
    if action == "ack":
        alert = db.update_alert_status(aid, "Acknowledged", session["username"])
    elif action == "resolve":
        alert = db.update_alert_status(aid, "Resolved", session["username"])
    else:
        raise web.HTTPBadRequest(reason="Invalid alert action")
    if not alert:
        raise web.HTTPNotFound(reason="Alert not found")
    db.add_log("safety", "alert-mgr", "Info", session["username"], f"Alert {aid} marked {alert['status']}.")
    await hub.broadcast_state()
    return web.json_response({"ok": True, "alert": alert})


async def handle_list_logs(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    logs = db.list_logs(
        search=request.query.get("search", ""),
        category=request.query.get("category", "all"),
        source=request.query.get("source", "all"),
        severity=request.query.get("severity", "all"),
        limit=int(request.query.get("limit", "250")),
    )
    return web.json_response({"logs": logs})


async def handle_export_logs_csv(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    logs = db.list_logs(limit=1000)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "timestamp_utc", "category", "source", "severity", "actor", "session_id", "description"])
    for r in logs:
        writer.writerow([r["id"], r["timestamp"], r["category"], r["source"], r["severity"], r["actor"], r["session_id"] or "", r["description"]])
    return web.Response(
        text=buf.getvalue(),
        content_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="sentrix-audit-logs-utc.csv"'},
    )


async def handle_list_ai_events(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    events = db.list_ai_events(
        search=request.query.get("search", ""),
        label=request.query.get("label", "all"),
        session_id=request.query.get("session_id", "all"),
    )
    return web.json_response({"events": events})


async def handle_get_settings(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    return web.json_response(
        {
            "settings": db.get_settings(),
            "firmware_bounds": {
                "min_pwm": MIN_FIRMWARE_PWM,
                "max_pwm": MAX_FIRMWARE_PWM,
                "min_lease_ms": MIN_LEASE_MS,
                "max_lease_ms": MAX_LEASE_MS,
            },
        }
    )


async def handle_update_settings(request: web.Request) -> web.Response:
    session = require_auth(request, ("Admin", "Operator"))
    db: Database = request.app["db"]
    hub: WebSocketHub = request.app["hub"]
    body = await _json_body(request)

    allowed_keys = {
        "robot_name",
        "time_format",
        "speed_limit_pwm",
        "command_lease_ms",
        "joystick_sensitivity",
        "distance_unit",
        "stale_threshold_s",
        "session_timeout_min",
        "wifi_ssid",
        "ws_reconnect_ms",
        "alert_low_battery_v",
        "alert_critical_battery_v",
    }
    cleaned: dict[str, str] = {}
    for k, v in body.items():
        if k not in allowed_keys:
            continue
        if k == "session_timeout_min" and session["role"] != "Admin":
            raise web.HTTPForbidden(reason="Only Admin can modify session timeout")
        if k == "speed_limit_pwm":
            cleaned[k] = str(max(MIN_FIRMWARE_PWM, min(MAX_FIRMWARE_PWM, int(v))))
        elif k == "command_lease_ms":
            cleaned[k] = str(max(MIN_LEASE_MS, min(MAX_LEASE_MS, int(v))))
        elif k == "stale_threshold_s":
            cleaned[k] = str(max(2, min(30, int(v))))
        else:
            cleaned[k] = str(v)[:120]

    updated = db.update_settings(cleaned)
    db.add_log("diagnostics", "settings-cfg", "Info", session["username"], f"Updated configuration keys: {', '.join(sorted(cleaned.keys())) or 'none'}.")
    await hub.broadcast_state()
    return web.json_response({"ok": True, "settings": updated})


async def handle_analytics(request: web.Request) -> web.Response:
    require_auth(request)
    db: Database = request.app["db"]
    missions = db.list_mission_sessions()
    telemetry = db.get_telemetry_history(60)
    ai_events = db.list_ai_events()
    alerts = db.list_alerts()
    total_mission_s = sum(int(m["duration_s"]) for m in missions)
    total_commands = sum(int(m["command_count"]) for m in missions)
    voltages = [float(t["voltage"]) for t in telemetry]
    avg_v = round(sum(voltages) / len(voltages), 2) if voltages else 0.0
    min_v = round(min(voltages), 2) if voltages else 0.0
    max_v = round(max(voltages), 2) if voltages else 0.0
    return web.json_response(
        {
            "summary": {
                "mission_count": len(missions),
                "total_mission_s": total_mission_s,
                "total_commands": total_commands,
                "alert_count": len(alerts),
                "active_alerts": sum(1 for a in alerts if a["status"] == "Active"),
                "ai_demo_events": len(ai_events),
                "avg_voltage": avg_v,
                "min_voltage": min_v,
                "max_voltage": max_v,
            },
            "missions": missions,
            "telemetry": telemetry,
            "ai_events": ai_events,
        }
    )


def register_api_routes(app: web.Application) -> None:
    app.router.add_post("/api/auth/login", handle_login)
    app.router.add_post("/api/auth/logout", handle_logout)
    app.router.add_get("/api/auth/me", handle_me)
    app.router.add_post("/api/auth/password", handle_change_password)
    app.router.add_get("/api/users", handle_list_users)
    app.router.add_post("/api/users", handle_create_user)
    app.router.add_patch("/api/users/{id}", handle_update_user)

    app.router.add_get("/api/state", handle_state)
    app.router.add_post("/api/safety/estop", handle_estop)
    app.router.add_post("/api/safety/reset", handle_estop_reset)
    app.router.add_post("/api/control/mode", handle_mode_set)
    app.router.add_post("/api/control/lock", handle_control_lock)
    app.router.add_post("/api/control/motor-test", handle_motor_test)
    app.router.add_post("/api/system/restart", handle_system_restart)

    app.router.add_get("/api/missions", handle_list_missions)
    app.router.add_post("/api/missions/start", handle_start_mission)
    app.router.add_post("/api/missions/{id}/status", handle_update_mission)

    app.router.add_get("/api/alerts", handle_list_alerts)
    app.router.add_post("/api/alerts/{id}/{action}", handle_alert_action)

    app.router.add_get("/api/logs", handle_list_logs)
    app.router.add_get("/api/logs/export.csv", handle_export_logs_csv)
    app.router.add_get("/api/ai-events", handle_list_ai_events)

    app.router.add_get("/api/settings", handle_get_settings)
    app.router.add_put("/api/settings", handle_update_settings)
    app.router.add_get("/api/analytics", handle_analytics)
