"""ASGI middleware enforcing same-origin requests to a loopback host.

- Host must be 127.0.0.1:<port> or localhost:<port> (blocks DNS-rebinding attacks).
- If an Origin header is present it must be one of those origins.
- State-changing methods (POST/PUT/PATCH/DELETE) must carry an allowed Origin, so a page on
  another site cannot drive the app even with a "simple" cross-site form post.

Engine mode (ADR-006) swaps this for EngineOnlyMiddleware: the app sits behind Nhịp's server,
which calls it server to server with a per-run key.
"""

from __future__ import annotations

import hmac
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
LOOPBACK_NAMES = ("127.0.0.1", "localhost")


class LocalOnlyMiddleware:
    def __init__(self, app: ASGIApp, port: int) -> None:
        self.app = app
        self.allowed_hosts = {f"{name}:{port}" for name in LOOPBACK_NAMES}
        self.allowed_origins = {f"http://{host}" for host in self.allowed_hosts}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        host = headers.get("host", "")
        origin = headers.get("origin")
        method = scope.get("method", "GET")
        reason: str | None = None
        if host not in self.allowed_hosts:
            reason = "host không hợp lệ"
        elif origin is not None and origin not in self.allowed_origins:
            reason = "origin không hợp lệ"
        elif method in UNSAFE_METHODS and origin is None:
            reason = "thiếu header Origin"
        if reason is None:
            await self.app(scope, receive, send)
            return
        await _deny(send, 403, reason)


KEY_HEADER = "x-engine-key"


class EngineOnlyMiddleware:
    """Every request must carry the per-run key in X-Engine-Key and a loopback Host. An Origin
    header means a browser reached the engine directly, which never happens through Nhịp's
    server, so it is refused."""

    def __init__(self, app: ASGIApp, port: int, key: str) -> None:
        if not isinstance(key, str) or not key.strip():
            raise ValueError("engine_key không được rỗng")
        self.app = app
        self.allowed_hosts = {f"{name}:{port}" for name in LOOPBACK_NAMES}
        self.key = key.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
        supplied = headers.get(KEY_HEADER, "")
        if headers.get("host", "") not in self.allowed_hosts:
            await _deny(send, 403, "host không hợp lệ")
        elif "origin" in headers:
            await _deny(send, 403, "trình duyệt không gọi thẳng bộ máy")
        elif (
            not self.key.strip()
            or not supplied
            or not hmac.compare_digest(supplied.encode(), self.key)
        ):
            await _deny(send, 401, "thiếu khoá")
        else:
            await self.app(scope, receive, send)


async def _deny(send: Send, status: int, reason: str) -> None:
    body = f'{{"detail": "Từ chối: {reason}"}}'.encode()
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json; charset=utf-8"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})
