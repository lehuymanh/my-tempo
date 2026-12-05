"""Start-up helpers for `toeic-app serve`: busy port handling and opening the browser.

The installed app is started from a shortcut, so a second click (or another program on port
8765) must not end in a traceback.
"""

from __future__ import annotations

import http.client
import json
import socket
import threading
import time
import webbrowser
from typing import Literal

APP_ID = "toeic-grader"
HEALTH_PATH = "/api/health"

PortState = Literal["free", "ours", "other"]


def port_state(host: str, port: int, timeout: float = 1.5) -> PortState:
    """'ours' when this app already answers on the port, 'other' for any other listener."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            pass
    except OSError:
        return "free"
    try:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)
        try:
            conn.request("GET", HEALTH_PATH, headers={"Host": f"{host}:{port}"})
            resp = conn.getresponse()
            body = resp.read(4096)
        finally:
            conn.close()
        if resp.status == 200 and json.loads(body).get("app") == APP_ID:
            return "ours"
    except (OSError, ValueError, http.client.HTTPException):
        pass
    return "other"


def can_bind(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((host, port))
        except OSError:
            return False
    return True


def find_free_port(host: str, start: int, tries: int = 50) -> int:
    """First port from `start` that can be bound and that nothing listens on."""
    for port in range(start, min(start + tries, 65536)):
        if port_state(host, port, timeout=0.3) == "free" and can_bind(host, port):
            return port
    raise OSError(f"no free port in {start}-{start + tries - 1}")


def wait_until_listening(host: str, port: int, timeout: float = 120.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with socket.create_connection((host, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def open_browser_when_ready(url: str, host: str, port: int) -> threading.Thread:
    """Open the browser only once the server accepts connections (start-up takes seconds)."""

    def run() -> None:
        if wait_until_listening(host, port):
            webbrowser.open(url)

    thread = threading.Thread(target=run, name="open-browser", daemon=True)
    thread.start()
    return thread
