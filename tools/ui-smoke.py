"""Kiểm chứng giao diện mặc định của Nhịp bằng Playwright 1-shot (engine/.venv).

Chạy nhanh & tiết kiệm token gấp ~6–30x so với CLI tương tác từng bước:
  engine/.venv/Scripts/python.exe tools/ui-smoke.py
  engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode
  engine/.venv/Scripts/python.exe tools/ui-smoke.py --routes "#/,#/progress,#/vocab,#/mistakes" --file-mode

Khởi động tạm `node tools/server.mjs --data .tmp/ui-smoke-data --port <port>` (trừ khi truyền --url),
quét ma trận 12+1 màn hình (+ Zoom 150% và 200% trên 1366x768) x sáng/tối x 3 mức motion (full, subtle, off) kiểm:
  - 0 lỗi console / pageerror / HTTP >= 400
  - 0 tràn ngang (scrollWidth <= innerWidth)
  - CLS < 0.05 trên từng route (PerformanceObserver layout-shift, bỏ qua hadRecentInput)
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
DEFAULT_ROUTES = [
    "#/",
    "#/progress",
    "#/vocab",
    "#/mistakes",
    "#/notes",
    "#/dictation",
    "#/de-sach",
    "#/practice",  # tên cũ, vẫn mở Đề & sách
    "#/calendar",
    "#/review",
    "#/settings",
    "#/sw",
    "#/visual-dict",
]

# 12 màn hình desktop + Zoom 150%/200% trên 1366x768 + 1 màn hình điện thoại (12+1)
# Mỗi mục: (tên, width_css, height_css, device_scale_factor)
VIEWPORTS: list[tuple[str, int, int, float]] = [
    ("1280x720", 1280, 720, 1.0),
    ("1280x800", 1280, 800, 1.0),
    ("1366x768", 1366, 768, 1.0),
    ("1366x768@150%", 911, 512, 1.5),
    ("1366x768@200%", 683, 384, 2.0),
    ("1440x900", 1440, 900, 1.0),
    ("1512x982", 1512, 982, 1.0),
    ("1536x864", 1536, 864, 1.0),
    ("1680x1050", 1680, 1050, 1.0),
    ("1728x1117", 1728, 1117, 1.0),
    ("1920x1080", 1920, 1080, 1.0),
    ("2560x1440", 2560, 1440, 1.0),
    ("3440x1440", 3440, 1440, 1.0),
    ("3840x2160", 3840, 2160, 1.0),
    ("375x812", 375, 812, 2.0),
]

MOTION_VIEWPORTS = {"1366x768", "1920x1080", "375x812"}
THEMES = ["light", "dark"]
MOTIONS = ["full", "subtle", "off"]
CLS_LIMIT = 0.05
ALLOWED_EXTERNAL_HOSTS: set[str] = set()  # v8-5: không còn gọi Google Fonts

CLS_INIT_SCRIPT = """
(() => {
  window.__nhipCls = 0;
  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) {
          window.__nhipCls += Number(entry.value) || 0;
        }
      }
    });
    po.observe({ type: 'layout-shift', buffered: true });
  } catch (e) {
    window.__nhipClsUnsupported = true;
  }
})();
"""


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
    exe = os.environ.get("NHIP_E2E_CHROMIUM", "")
    attempts = []
    if exe and Path(exe).exists():
        attempts.append({"executable_path": exe, "headless": True})
    attempts += [
        {"channel": "msedge", "headless": True},
        {"channel": "chrome", "headless": True},
        {"headless": True},
    ]
    last_err = None
    for kwargs in attempts:
        try:
            return p.chromium.launch(**kwargs), kwargs.get("channel") or ("tuy-chon" if "executable_path" in kwargs else "chromium")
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


def attach_listeners(page, base_url: str, console_errors: list[str], page_errors: list[str], http_errors: list[str], external_reqs: list[str]) -> None:
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on(
        "response",
        lambda res: http_errors.append(f"{res.status} {res.url}") if res.status >= 400 and res.url.startswith(base_url) else None,
    )
    page.on("request", lambda req: external_reqs.append(req.url) if not is_allowed_url(req.url, base_url) else None)


def set_theme_and_motion(page, theme: str, motion: str) -> None:
    page.evaluate(
        """([t, m]) => {
          document.documentElement.setAttribute('data-theme', t);
          try { localStorage.setItem('nhip-toeic:theme', t); } catch {}
          if (window.TA && window.TA.motion && typeof window.TA.motion.apply === 'function') {
            window.TA.motion.apply(m);
          } else {
            document.documentElement.setAttribute('data-motion', m);
            try { localStorage.setItem('nhip-toeic:motion', m); } catch {}
          }
        }""",
        [theme, motion],
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Playwright 1-shot UI smoke cho Nhịp (12+1 màn hình, CLS, 3 mức motion)")
    parser.add_argument("--url", default="", help="URL máy chủ đang chạy (bỏ trống sẽ tự mở server tạm)")
    parser.add_argument("--routes", default=",".join(DEFAULT_ROUTES), help="Danh sách hash route cách nhau bởi dấu phẩy")
    parser.add_argument("--file-mode", action="store_true", help="Kiểm thêm chế độ mở trực tiếp file://")
    parser.add_argument("--all-motion-viewports", action="store_true", help="Quét cả 3 mức motion trên toàn bộ 15 viewport (mặc định: full trên cả 15 viewport, subtle/off trên 1366/1920/375)")
    parser.add_argument("--cls-limit", type=float, default=CLS_LIMIT, help="Ngưỡng CLS tối đa cho phép (mặc định 0.05)")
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
    cls_violations: list[dict] = []
    motion_errors: list[str] = []
    max_cls = 0.0
    checks = 0
    file_mode_ok = None
    channel = ""

    try:
        if proc is not None:
            wait_server(base_url)

        with sync_playwright() as p:
            browser, channel = launch_browser(p)
            try:
                # Nhóm viewport theo device_scale_factor để tái sử dụng context nhanh mà vẫn giữ đúng DPR/Zoom
                by_dpr: dict[float, list[tuple[str, int, int, float]]] = {}
                for vp in VIEWPORTS:
                    by_dpr.setdefault(vp[3], []).append(vp)

                for dpr, vp_group in by_dpr.items():
                    first_w, first_h = vp_group[0][1], vp_group[0][2]
                    ctx = browser.new_context(viewport={"width": first_w, "height": first_h}, device_scale_factor=dpr)
                    ctx.add_init_script(CLS_INIT_SCRIPT)
                    page = ctx.new_page()
                    attach_listeners(page, base_url, console_errors, page_errors, http_errors, external_reqs)

                    page.goto(f"{base_url}/", wait_until="networkidle")
                    page.wait_for_function("() => Boolean(window.TA && window.TA.store && window.TA.router)")

                    for vp_name, w, h, _ in vp_group:
                        page.set_viewport_size({"width": w, "height": h})
                        motions_for_vp = MOTIONS if (args.all_motion_viewports or vp_name in MOTION_VIEWPORTS) else ["full"]
                        for motion in motions_for_vp:
                            for theme in THEMES:
                                set_theme_and_motion(page, theme, motion)
                                for route in routes:
                                    page.evaluate(
                                        "(r) => { window.__nhipCls = 0; location.hash = r; }",
                                        route,
                                    )
                                    # Chờ 2 khung rAF + một nhịp ngắn để bố cục & layout-shift ổn định
                                    page.evaluate(
                                        "() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(res, 60))))"
                                    )
                                    m = page.evaluate(
                                        """() => ({
                                          sw: document.documentElement.scrollWidth,
                                          iw: window.innerWidth,
                                          cls: Number(window.__nhipCls || 0),
                                          dataMotion: document.documentElement.getAttribute('data-motion') || '',
                                          motionLevel: (window.TA && window.TA.motion && typeof window.TA.motion.level === 'function')
                                            ? window.TA.motion.level() : ''
                                        })"""
                                    )
                                    checks += 1
                                    cls_val = round(float(m["cls"]), 4)
                                    if cls_val > max_cls:
                                        max_cls = cls_val
                                    if cls_val >= args.cls_limit:
                                        cls_violations.append(
                                            {"theme": theme, "motion": motion, "viewport": vp_name, "route": route, "cls": cls_val}
                                        )
                                    if m["sw"] > m["iw"]:
                                        overflows.append(
                                            {
                                                "theme": theme,
                                                "motion": motion,
                                                "viewport": vp_name,
                                                "route": route,
                                                "scrollWidth": m["sw"],
                                                "innerWidth": m["iw"],
                                            }
                                        )
                                    if m["dataMotion"] and m["dataMotion"] != motion:
                                        motion_errors.append(f"{vp_name}/{theme}/{route}: data-motion={m['dataMotion']} != {motion}")
                                    if shot_dir and motion == "full" and vp_name in ("1366x768", "1920x1080", "375x812"):
                                        slug = route.strip("#/").replace("/", "_").replace("?", "_") or "home"
                                        page.screenshot(path=str(shot_dir / f"{slug}-{theme}-{vp_name}.png"))
                    ctx.close()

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
    ok = (
        not (console_errors or page_errors or http_errors or external_reqs or overflows or cls_violations or motion_errors)
        and (file_mode_ok is not False)
    )
    summary = {
        "ok": ok,
        "channel": channel,
        "elapsed_s": elapsed_s,
        "viewports": len(VIEWPORTS),
        "motions": MOTIONS,
        "checks": checks,
        "max_cls": max_cls,
        "cls_violations": cls_violations[:10],
        "overflows": overflows[:10],
        "motion_errors": motion_errors[:10],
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
