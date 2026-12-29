"""Application factory for SENTRIX Control Station."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from aiohttp import web

from .api import register_api_routes
from .config import DB_PATH, STATIC_DIR
from .db import Database
from .rover import SimulatedRover
from .ws_hub import WebSocketHub


@web.middleware
async def cache_and_security_headers(request: web.Request, handler: Any) -> web.StreamResponse:
    response = await handler(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    if request.path.startswith("/static/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    elif request.path == "/":
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


def create_app(db_path: Path | str = DB_PATH) -> web.Application:
    app = web.Application(middlewares=[cache_and_security_headers])
    db = Database(db_path)
    rover = SimulatedRover(db)
    hub = WebSocketHub(db, rover)

    app["db"] = db
    app["rover"] = rover
    app["hub"] = hub

    register_api_routes(app)
    app.router.add_get("/ws", hub.handle_ws)

    async def health_handler(_request: web.Request) -> web.Response:
        return web.json_response({"status": "ok"})

    async def index_handler(_request: web.Request) -> web.FileResponse:
        return web.FileResponse(STATIC_DIR / "index.html")

    app.router.add_get("/healthz", health_handler)
    app.router.add_get("/", index_handler)
    app.router.add_static("/static/", path=STATIC_DIR, name="static")

    # Catch-all for SPA client-side routes (excluding /api and /ws and /static)
    async def spa_fallback(request: web.Request) -> web.StreamResponse:
        if request.path.startswith("/api/") or request.path.startswith("/ws"):
            raise web.HTTPNotFound()
        return web.FileResponse(STATIC_DIR / "index.html")

    app.router.add_get("/{tail:.*}", spa_fallback)

    async def on_startup(application: web.Application) -> None:
        await application["hub"].start_background_loops()

    async def on_cleanup(application: web.Application) -> None:
        await application["hub"].stop_background_loops()
        application["db"].close()

    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app
