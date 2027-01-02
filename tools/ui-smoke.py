"""Kiểm nhanh giao diện PC qua Playwright 1-shot (console/pageerror/HTTP, tràn ngang, tràn #main-nav, CLS < 0.05, mạng lạ, file://); in 1 dòng JSON.
Dùng: engine/.venv/Scripts/python.exe tools/ui-smoke.py [--profile full|core] [--viewports ...] [--url URL] [--routes ...] [--file-mode]."""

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
sys.path.insert(0, str(ROOT / "tools" / "tests"))
from e2e_chung import CO_TRINH_DUYET, moi_truong_rieng  # noqa: E402
from e2e_chung import (  # noqa: E402
    DESKTOP_CORE_VIEWPORTS,
    DESKTOP_MOTION_VIEWPORTS,
    DESKTOP_SHOT_VIEWPORTS,
    DESKTOP_VIEWPORTS,
    parse_desktop_viewports,
)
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
    "#/kham-tu",
    "#/settings",
    "#/sw",
    "#/visual-dict",
]

# Chuẩn độ phân giải PC lấy từ tools/tests/e2e_chung.py (không kiểm tra điện thoại)
VIEWPORTS: list[tuple[str, int, int, float]] = list(DESKTOP_VIEWPORTS)
MOTION_VIEWPORTS: set[str] = set(DESKTOP_MOTION_VIEWPORTS)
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
            return p.chromium.launch(args=CO_TRINH_DUYET, **kwargs), kwargs.get("channel") or ("tuy-chon" if "executable_path" in kwargs else "chromium")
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
    parser = argparse.ArgumentParser(description="Playwright 1-shot UI smoke cho Nhịp trên màn hình PC (CLS, #main-nav, 3 mức motion)")
    parser.add_argument("--url", default="", help="URL máy chủ đang chạy (bỏ trống sẽ tự mở server tạm)")
    parser.add_argument("--routes", default=",".join(DEFAULT_ROUTES), help="Danh sách hash route cách nhau bởi dấu phẩy")
    parser.add_argument("--profile", choices=["full", "core"], default="full", help="full: toàn bộ 26 độ phân giải PC (mặc định); core: 6 khung PC cốt lõi")
    parser.add_argument("--viewports", default="", help="Danh sách viewport PC (tên trong DESKTOP_VIEWPORTS hoặc WxH[@DPR]) cách nhau bởi dấu phẩy; ghi đè --profile")
    parser.add_argument("--shot-viewports", default=",".join(DESKTOP_SHOT_VIEWPORTS), help="Danh sách viewport lưu ảnh khi bật --screenshot-dir")
    parser.add_argument("--list-viewports", action="store_true", help="In JSON danh sách viewport PC đang chọn rồi thoát")
    parser.add_argument("--file-mode", action="store_true", help="Kiểm thêm chế độ mở trực tiếp file://")
    parser.add_argument("--all-motion-viewports", action="store_true", help="Quét cả 3 mức motion trên toàn bộ viewport PC đã chọn")
    parser.add_argument("--cls-limit", type=float, default=CLS_LIMIT, help="Ngưỡng CLS tối đa cho phép (mặc định 0.05)")
    parser.add_argument("--screenshot-dir", default="", help="Thư mục lưu ảnh khi muốn chụp (vd .tmp/shots)")
    args = parser.parse_args()

    if args.viewports.strip():
        selected_viewports = parse_desktop_viewports(args.viewports)
        profile_name = "custom"
    elif args.profile == "core":
        selected_viewports = list(DESKTOP_CORE_VIEWPORTS)
        profile_name = "core"
    else:
        selected_viewports = list(VIEWPORTS)
        profile_name = "full"

    shot_viewports = {s.strip() for s in args.shot_viewports.split(",") if s.strip()}

    if args.list_viewports:
        print(json.dumps({
            "profile": profile_name,
            "count": len(selected_viewports),
            "viewports": [{"name": n, "width": w, "height": h, "dpr": d} for n, w, h, d in selected_viewports],
        }, ensure_ascii=False))
        return 0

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
            env=moi_truong_rieng(tmp_data),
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
    nav_overflows: list[dict] = []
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
                for vp in selected_viewports:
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
                                        """() => {
                                          const nav = document.querySelector('#main-nav');
                                          const navBad = [];
                                          if (window.innerWidth >= 1024 && nav && nav.offsetParent !== null) {
                                            for (const el of nav.querySelectorAll('a, button')) {
                                              const r = el.getBoundingClientRect();
                                              if (!r.width || !r.height) continue;
                                              if (r.right > window.innerWidth + 1 || r.left < -1 || el.scrollWidth > el.clientWidth + 2) {
                                                navBad.push((el.textContent || '').trim().slice(0, 32));
                                              }
                                            }
                                          }
                                          return {
                                            sw: document.documentElement.scrollWidth,
                                            iw: window.innerWidth,
                                            cls: Number(window.__nhipCls || 0),
                                            navBad,
                                            dataMotion: document.documentElement.getAttribute('data-motion') || '',
                                            motionLevel: (window.TA && window.TA.motion && typeof window.TA.motion.level === 'function')
                                              ? window.TA.motion.level() : ''
                                          };
                                        }"""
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
                                    if m["navBad"]:
                                        nav_overflows.append(
                                            {
                                                "theme": theme,
                                                "motion": motion,
                                                "viewport": vp_name,
                                                "route": route,
                                                "items": m["navBad"][:5],
                                            }
                                        )
                                    if m["dataMotion"] and m["dataMotion"] != motion:
                                        motion_errors.append(f"{vp_name}/{theme}/{route}: data-motion={m['dataMotion']} != {motion}")
                                    if shot_dir and motion == "full" and vp_name in shot_viewports:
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
        not (console_errors or page_errors or http_errors or external_reqs or overflows or nav_overflows or cls_violations or motion_errors)
        and (file_mode_ok is not False)
    )
    summary = {
        "ok": ok,
        "profile": profile_name,
        "channel": channel,
        "elapsed_s": elapsed_s,
        "viewports": len(selected_viewports),
        "motions": MOTIONS,
        "checks": checks,
        "max_cls": max_cls,
        "cls_violations": cls_violations[:10],
        "overflows": overflows[:10],
        "nav_overflows": nav_overflows[:10],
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
