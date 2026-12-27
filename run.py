"""Entrypoint to launch the SENTRIX Control Station web server."""

from __future__ import annotations

from aiohttp import web

from server.app import create_app
from server.config import HOST, PORT


def main() -> None:
    app = create_app()
    print(f"SENTRIX Control Station listening on http://{HOST}:{PORT}")
    web.run_app(app, host=HOST, port=PORT, print=None)


if __name__ == "__main__":
    main()
