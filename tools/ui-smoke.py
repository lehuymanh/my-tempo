"""Kiểm chứng giao diện mặc định của Nhịp bằng Playwright 1-shot (engine/.venv).

Chạy nhanh & tiết kiệm token gấp ~6–30x so với CLI tương tác từng bước:
  engine/.venv/Scripts/python.exe tools/ui-smoke.py
  engine/.venv/Scripts/python.exe tools/ui-smoke.py --routes "#/,#/progress,#/vocab,#/mistakes" --file-mode

Khởi động tạm `node tools/server.mjs --data .tmp/ui-smoke-data --port <port>` (trừ khi truyền --url),
quét ma trận sáng/tối x (1366x768, 1920x1080, 375x812) kiểm:
  - 0 lỗi console / pageerror / HTTP >= 400
  - 0 tràn ngang (scrollWidth <= innerWidth)
  - 0 yêu cầu mạng ngoài dự kiến (ngoài Google Fonts trong index.html)
  - tuỳ chọn kiểm thêm chế độ mở trực tiếp file:// (--file-mode)
và in một dòng JSON gọn duy nhất; tự tắt server và dọn dữ liệu tạm trong finally.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ROUTES = ["#/", "#/progress", "#/vocab", "#/mistakes", "#/notes", "#/dictation"]
VIEWPORTS = [
    ("1366x768", 1366, 768),
    ("1920x1080", 1920, 1080),
    ("375x812", 375, 812),
]
THEMES = ["light", "dark"]
ALLOWED_EXTERNAL_HOSTS = {"fonts.googleapis.com", "fonts.gstatic.com"}


def pick_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_server(base_url: str, timeout_s: float = 15.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/", timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.15)
    raise RuntimeError(f"Máy chủ Nhịp không phản hồi tại {base_url} sau {timeout_s}s")


def launch_browser(p):
    # Ưu tiên Edge/Chrome có sẵn trên Windows/CI, sau đó mới rơi về Chromium bundled.
    attempts = [
        {"channel": "msedge", "headless": True},
        {"channel": "chrome", "headless": True},
        {"headless": True},
    ]
    last_err = None
    for kwargs in attempts:
        try:
            return p.chromium.launch(**kwargs), kwargs.get("channel", "chromium")
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Không khởi động được trình duyệt Playwright: {last_err}")


def is_allowed_url(url: str, base_origin: str) -> bool:
    if not url or url.startswith(("data:", "blob:", "about:", "file:")):
        return True
    if base_origin and url.startswith(base_origin):
        return True
    try:
        from urllib.parse import urlparse

        host = (urlparse(url).hostname or "").lower()
        return host in ALLOWED_EXTERNAL_HOSTS
    except Exception:
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Playwright 1-shot UI smoke cho Nhịp")
    parser.add_argument("--url", default="", help="URL máy chủ đang chạy (bỏ trống sẽ tự mở server tạm)")
    parser.add_argument("--routes", default=",".join(DEFAULT_ROUTES), help="Danh sách hash route cách nhau bởi dấu phẩy")
    parser.add_argument("--file-mode", action="store_true", help="Kiểm thêm chế độ mở trực tiếp file://")
    parser.add_argument("--screenshot-dir", default="", help="Thư mục lưu ảnh khi muốn chụp (vd .tmp/shots)")
    args = parser.parse_args()

    from playwright.sync_api import sync_playwright

    routes = [r.strip() for r in args.routes.split(",") if r.strip()]
    proc = None
    tmp_data = None
    base_url = args.url.rstrip("/")

    if not base_url:
        port = pick_free_port()
        tmp_data = ROOT / ".tmp" / f"ui-smoke-{os.getpid()}-{port}"
        tmp_data.mkdir(parents=True, exist_ok=True)
        base_url = f"http://127.0.0.1:{port}"
        proc = subprocess.Popen(
            ["node", "tools/server.mjs", "--data", str(tmp_data), "--port", str(port)],
            cwd=str(ROOT),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    shot_dir = Path(args.screenshot_dir) if args.screenshot_dir else None
    if shot_dir:
        shot_dir.mkdir(parents=True, exist_ok=True)

    started = time.perf_counter()
    console_errors: list[str] = []
    page_errors: list[str] = []
    http_errors: list[str] = []
    external_reqs: list[str] = []
    overflows: list[dict] = []
    checks = 0
    file_mode_ok = None
    channel = ""

    try:
        if proc is not None:
            wait_server(base_url)

        with sync_playwright() as p:
            browser, channel = launch_browser(p)
            try:
                ctx = browser.new_context(viewport={"width": 1366, "height": 768})
                page = ctx.new_page()

                def on_console(msg):
                    if msg.type == "error":
                        console_errors.append(msg.text)

                def on_pageerror(err):
                    page_errors.append(str(err))

                def on_response(res):
                    if res.status >= 400 and res.url.startswith(base_url):
                        http_errors.append(f"{res.status} {res.url}")

                def on_request(req):
                    if not is_allowed_url(req.url, base_url):
                        external_reqs.append(req.url)

                page.on("console", on_console)
                page.on("pageerror", on_pageerror)
                page.on("response", on_response)
                page.on("request", on_request)

                page.goto(f"{base_url}/", wait_until="networkidle")
                page.wait_for_function("() => Boolean(window.TA && window.TA.store && window.TA.router)")

                for theme in THEMES:
                    page.evaluate(
                        "(t) => { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('nhip-toeic:theme', t); } catch {} }",
                        theme,
                    )
                    for vp_name, w, h in VIEWPORTS:
                        page.set_viewport_size({"width": w, "height": h})
                        for route in routes:
                            page.evaluate("(r) => { location.hash = r; }", route)
                            page.wait_for_timeout(140)
                            m = page.evaluate(
                                "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, title: document.title })"
                            )
                            checks += 1
                            if m["sw"] > m["iw"]:
                                overflows.append(
                                    {"theme": theme, "viewport": vp_name, "route": route, "scrollWidth": m["sw"], "innerWidth": m["iw"]}
                                )
                            if shot_dir:
                                slug = route.strip("#/").replace("/", "_").replace("?", "_") or "home"
                                page.screenshot(path=str(shot_dir / f"{slug}-{theme}-{vp_name}.png"))

                if args.file_mode:
                    file_ctx = browser.new_context(viewport={"width": 1366, "height": 768})
                    fp = file_ctx.new_page()
                    f_errs: list[str] = []
                    fp.on("pageerror", lambda e: f_errs.append(str(e)))
                    fp.on("console", lambda m: f_errs.append(m.text) if m.type == "error" else None)
                    fp.goto(f"{(ROOT / 'index.html').as_uri()}#/progress", wait_until="domcontentloaded")
                    fp.wait_for_function("() => Boolean(window.TA && window.TA.store)")
                    fp.wait_for_timeout(150)
                    has_ta = fp.evaluate("() => Boolean(window.TA && window.TA.stats && window.TA.vocabPacks)")
                    file_mode_ok = bool(has_ta and not f_errs)
                    if f_errs:
                        page_errors.extend([f"file:// {x}" for x in f_errs])
                    file_ctx.close()
                ctx.close()
            finally:
                browser.close()
    finally:
        if proc is not None:
            try:
                proc.terminate()
                proc.wait(timeout=5)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if tmp_data is not None and tmp_data.exists():
            shutil.rmtree(tmp_data, ignore_errors=True)

    elapsed_s = round(time.perf_counter() - started, 2)
    ok = not (console_errors or page_errors or http_errors or external_reqs or overflows) and (file_mode_ok is not False)
    summary = {
        "ok": ok,
        "channel": channel,
        "elapsed_s": elapsed_s,
        "checks": checks,
        "overflows": overflows,
        "console_errors": console_errors[:10],
        "page_errors": page_errors[:10],
        "http_errors": http_errors[:10],
        "external_reqs": external_reqs[:10],
        "file_mode_ok": file_mode_ok,
    }
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
