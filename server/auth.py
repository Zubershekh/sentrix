"""Authentication, JWT session handling, and role-based access control for SENTRIX."""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from aiohttp import web

from .config import JWT_ALGORITHM, JWT_SECRET, SESSION_TIMEOUT_MINUTES
from .db import Database, hash_password, utc_now_iso, verify_password

COOKIE_NAME = "sentrix_token"


def _expires_iso(minutes: int = SESSION_TIMEOUT_MINUTES) -> str:
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")


def authenticate_user(db: Database, username: str, password: str) -> dict[str, Any] | None:
    """Validate credentials and return user record (without password_hash) or None."""
    row = db.conn.execute(
        "SELECT id, username, display_name, role, password_hash, active FROM users WHERE username = ?",
        (username.strip(),),
    ).fetchone()
    if not row or not row["active"]:
        return None
    if not verify_password(password, row["password_hash"]):
        return None
    return {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "role": row["role"],
    }


def create_session_token(db: Database, user: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    """Create a DB-backed session and signed JWT token."""
    settings = db.get_settings()
    timeout_min = int(settings.get("session_timeout_min", SESSION_TIMEOUT_MINUTES))
    session_id = secrets.token_urlsafe(18)
    now = utc_now_iso()
    expires_at = _expires_iso(timeout_min)

    db.conn.execute(
        """
        INSERT INTO sessions (id, user_id, username, role, created_at, expires_at, revoked)
        VALUES (?, ?, ?, ?, ?, ?, 0)
        """,
        (session_id, user["id"], user["username"], user["role"], now, expires_at),
    )
    db.conn.commit()

    payload = {
        "sub": user["username"],
        "uid": user["id"],
        "name": user["display_name"],
        "role": user["role"],
        "sid": session_id,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=timeout_min),
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    return token, {
        "session_id": session_id,
        "username": user["username"],
        "display_name": user["display_name"],
        "role": user["role"],
        "expires_at": expires_at,
    }


def verify_session_token(db: Database, token: str | None) -> dict[str, Any] | None:
    """Verify JWT signature, expiry, and non-revoked DB session."""
    if not token:
        return None
    try:
        decoded = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None

    row = db.conn.execute(
        "SELECT id, user_id, username, role, expires_at, revoked FROM sessions WHERE id = ?",
        (decoded.get("sid"),),
    ).fetchone()
    if not row or row["revoked"]:
        return None
    exp_dt = datetime.fromisoformat(row["expires_at"].replace("Z", "+00:00"))
    if exp_dt <= datetime.now(timezone.utc):
        return None
    return {
        "session_id": row["id"],
        "id": row["user_id"],
        "username": row["username"],
        "display_name": decoded.get("name", row["username"]),
        "role": row["role"],
        "expires_at": row["expires_at"],
    }


def revoke_session(db: Database, session_id: str) -> None:
    """Revoke an active session."""
    db.conn.execute("UPDATE sessions SET revoked = 1 WHERE id = ?", (session_id,))
    db.conn.commit()


def extract_token(request: web.Request) -> str | None:
    """Extract JWT from Authorization header or HttpOnly cookie."""
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    return request.cookies.get(COOKIE_NAME)


def require_auth(request: web.Request, allowed_roles: tuple[str, ...] = ("Admin", "Operator", "Viewer")) -> dict[str, Any]:
    """Ensure the request has a valid authenticated session and an allowed role."""
    db: Database = request.app["db"]
    session = verify_session_token(db, extract_token(request))
    if not session:
        raise web.HTTPUnauthorized(reason="Authentication required")
    if session["role"] not in allowed_roles:
        raise web.HTTPForbidden(reason=f"Role '{session['role']}' lacks permission for this action")
    return session


def change_user_password(db: Database, user_id: int, new_password: str) -> None:
    """Update a user's password hash."""
    db.conn.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        (hash_password(new_password), user_id),
    )
    db.conn.commit()
