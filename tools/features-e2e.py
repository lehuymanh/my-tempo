"""Kiểm thử tính năng của Nhịp qua trình duyệt thật (Playwright của engine/.venv), dùng cho kiểm thử cài đặt và chạy độc lập.

  engine/.venv/Scripts/python.exe tools/features-e2e.py [--url http://127.0.0.1:5180]
      [--giai-doan dau|sau-khoi-dong-lai] [--noi-viet] [--chi-noi-viet] [--json <tệp>]

Khi bỏ trống --url, script tự mở máy chủ tạm `node tools/server.mjs --data .tmp/features-e2e-... --port <port>` và dọn sạch khi xong.
tools/install-e2e.mjs gọi tệp này với --url sau khi cài gói vào máy và chép các bài mẫu content/examples/ vào content/sessions/.

- Giai đoạn "dau": quét mọi trang (sáng, tối × 1366, 375 px: 0 lỗi console, 0 lỗi trang, 0 HTTP >= 400, 0 yêu cầu mạng lạ,
  0 tràn ngang), rồi chạy các luồng chính bằng thao tác thật: hồ sơ, giao diện sáng/tối, 3 mức chuyển động, xuất sao lưu,
  làm bài Part 5, sổ lỗi sai và ôn xoáy, ôn thẻ, thêm từ, ghi chú, mindmap, con trỏ bàn phím, chọn từ ở chế độ Đọc, phòng thi thử (cả bằng bàn phím), chép chính tả, Từ điển Hình ảnh (#/visual-dict),
  Nói & Viết (#/sw/*, thư viện, phòng luyện, khởi động lại bộ máy), kịch bản Chaos/Persona (offline outbox, zoom 200% bấm đúp,
  đa tab, emoji + 20k ký tự + XSS, 0-byte upload), tải lại trang vẫn còn dữ liệu.
- Giai đoạn "sau-khoi-dong-lai": máy chủ đã tắt và mở lại; kiểm dữ liệu giai đoạn đầu vẫn còn (SQLite du-lieu/nhip.db).
- --noi-viet / --chi-noi-viet: bộ máy Nói & Viết đã cài (engine/.venv của bản cài): chờ "ready" và kiểm #/sw với bộ máy.

Trình duyệt: biến NHIP_E2E_CHROMIUM (đường dẫn Chromium) nếu có, không thì Edge, Chrome, rồi Chromium của Playwright.
In một dòng JSON tóm tắt; mã thoát 0 khi mọi bước đạt.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parent.parent

STATIC_ROUTES = [
    "#/", "#/calendar", "#/de-sach", "#/practice", "#/vocab", "#/review", "#/mistakes", "#/notes", "#/progress", "#/settings",
    "#/dictation", "#/dictation/new", "#/sw", "#/visual-dict", "#/method", "#/nguon", "#/tai-len", "#/mock/new",
]
SESSION_TABS = ["lesson", "notes", "vocab", "exercises", "dictation", "reflection"]
VIEWPORTS = [("1366x768", 1366, 768), ("375x812", 375, 812)]
THEMES = ["light", "dark"]
ALLOWED_EXTERNAL_HOSTS: set[str] = set()  # v8-5: không còn gọi Google Fonts

# Dấu vết giai đoạn đầu ghi vào dữ liệu, giai đoạn sau khởi động lại tìm lại
MARK_NAME = "Người kiểm thử"
MARK_NOTE = "Ghi chú kiểm thử cài đặt"
MARK_WORD = "reimburse"
MARK_MEANING = "hoàn trả chi phí (kiểm thử)"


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
    exe = os.environ.get("NHIP_E2E_CHROMIUM", "")
    attempts = []
    if exe and Path(exe).exists():
        attempts.append({"executable_path": exe, "headless": True})
    attempts += [{"channel": "msedge", "headless": True}, {"channel": "chrome", "headless": True}, {"headless": True}]
    last = None
    for kw in attempts:
        try:
            return p.chromium.launch(**kw), kw.get("channel") or ("tuy-chon" if "executable_path" in kw else "chromium")
        except Exception as exc:  # thử lựa chọn tiếp theo
            last = exc
    raise RuntimeError(f"không khởi động được trình duyệt: {last}")


class Run:
    """Ghi lỗi của trang theo từng bước, và kết quả các bước."""

    def __init__(self, page, base: str, shots: Path | None = None, standalone: bool = False):
        self.page = page
        self.base = base
        self.shots = shots
        self.standalone = standalone
        self.suppress_network_errors = False
        self.errors: list[str] = []
        self.steps: list[dict] = []
        page.on("console", self._on_console)
        page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))
        page.on("response", self._on_response)
        page.on("request", self._on_request)
        page.on("dialog", lambda d: d.accept())

    def _on_console(self, m):
        if m.type != "error":
            return
        if self.suppress_network_errors and re.search(r"ERR_INTERNET_DISCONNECTED|Failed to fetch|network|mất kết nối|save failed", m.text, re.I):
            return
        self.errors.append(f"console: {m.text}")

    def _on_response(self, res):
        if res.status >= 400 and res.url.startswith(self.base):
            if self.suppress_network_errors and res.status >= 500:
                return
            self.errors.append(f"HTTP {res.status} {res.url[len(self.base):]}")

    def _on_request(self, req):
        url = req.url
        if url.startswith((self.base, "data:", "blob:", "about:")):
            return
        if (urlparse(url).hostname or "").lower() not in ALLOWED_EXTERNAL_HOSTS:
            self.errors.append(f"mạng ngoài: {url[:120]}")

    def step(self, name: str, fn) -> bool:
        self.errors.clear()
        self.suppress_network_errors = False
        t0 = time.perf_counter()
        detail, ok = "", True
        try:
            detail = fn() or ""
        except Exception as exc:
            ok, detail = False, f"{type(exc).__name__}: {' '.join(str(exc).split())[:1200]}"
        finally:
            self.suppress_network_errors = False
        self.page.wait_for_timeout(150)
        errs = list(dict.fromkeys(self.errors))
        if errs:
            ok = False
        if not ok and self.shots:
            try:
                self.shots.mkdir(parents=True, exist_ok=True)
                self.page.screenshot(path=str(self.shots / f"truot-{len(self.steps) + 1:02d}-{name}.png"), full_page=True)
            except Exception:
                pass
        if not ok:
            for _ in range(2):
                try:
                    self.page.keyboard.press("Escape")
                    self.page.wait_for_timeout(150)
                except Exception:
                    pass
        self.steps.append({"buoc": name, "ok": ok, "chi_tiet": detail, "loi": errs[:12], "giay": round(time.perf_counter() - t0, 2)})
        return ok

    # --- tiện ích -----------------------------------------------------------------------------------------------
    def go(self, route: str, wait_ms: int = 350):
        self.page.evaluate("(h) => { location.hash = h; }", route)
        self.page.wait_for_timeout(wait_ms)

    def text(self) -> str:
        return self.page.inner_text("#app-main")

    def state(self) -> dict:
        return self.page.evaluate("() => fetch('/api/state', { credentials: 'same-origin' }).then((r) => r.json())")

    def settle(self, ms: int = 1200):
        """Chờ store ghi (debounce 350 ms) và /api/tx trả lời, để bước sau và lần tải lại thấy dữ liệu."""
        self.page.wait_for_timeout(ms)


def open_app(run: Run):
    run.page.goto(f"{run.base}/", wait_until="networkidle")
    run.page.wait_for_function("() => Boolean(window.TA && window.TA.store && window.TA.router)")
    run.page.wait_for_timeout(300)
    if run.standalone:
        st = run.state()
        if not st.get("exercises") or not st.get("vocab"):
            run.page.evaluate("() => { if (window.TA && window.TA.seed && typeof window.TA.seed.load === 'function') window.TA.seed.load(); }")
            run.settle(900)
    return run.page.title()


def discover(run: Run) -> list[str]:
    st = run.state()
    sessions = [s.get("id") for s in st.get("sessions", []) if s.get("id")]
    exercises = st.get("exercises", [])
    dictations = [d.get("id") for d in st.get("dictations", []) if d.get("id")]
    routes = [f"#/session/{sid}" for sid in sessions]
    if sessions:
        routes += [f"#/session/{sessions[0]}?tab={t}" for t in SESSION_TABS]
    routes += [f"#/quiz/{e['id']}" for e in exercises if e.get("id")]
    routes += [f"#/dictation/{d}" for d in dictations]
    # Phòng thi: mọi bài trang Bài tập có nút "Vào phòng thi" (đề thi thử và bộ câu nghe)
    run.go("#/practice", 500)
    routes += run.page.eval_on_selector_all('#app-main a[href^="#/exam/"]', "as => [...new Set(as.map(a => a.getAttribute('href')))]")
    return list(dict.fromkeys(routes))


def sweep(run: Run, routes: list[str]) -> str:
    problems: list[str] = []
    checks = 0
    for theme in THEMES:
        run.page.evaluate(
            "(t) => { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('nhip-toeic:theme', t); } catch {} }",
            theme,
        )
        for vp, w, h in VIEWPORTS:
            run.page.set_viewport_size({"width": w, "height": h})
            for r in routes:
                before = len(run.errors)
                run.go(r, 220)
                m = run.page.evaluate(
                    "() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth,"
                    " h1: (document.querySelector('#app-main h1') || {}).textContent || '',"
                    " len: ((document.querySelector('#app-main') || {}).innerText || '').length })"
                )
                checks += 1
                if m["sw"] > m["iw"]:
                    problems.append(f"tràn ngang {r} {theme} {vp}: {m['sw']}>{m['iw']}")
                if not m["h1"].strip() and m["len"] < 40:
                    problems.append(f"trang trống {r} {theme} {vp}")
                if len(run.errors) > before:
                    problems.append(f"lỗi ở {r} {theme} {vp}")
    run.page.set_viewport_size({"width": 1366, "height": 900})
    run.page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'light'); try { localStorage.setItem('nhip-toeic:theme', 'light'); } catch {} }")
    if problems:
        raise AssertionError("; ".join(problems[:12]))
    return f"{checks} lượt = {len(routes)} trang × sáng/tối × 1366/375 px"


# --- các luồng chính ----------------------------------------------------------------------------------------------

def flow_profile(run: Run) -> str:
    run.go("#/settings", 500)
    run.page.fill('input[name="name"]', MARK_NAME)
    run.page.locator('form:has(input[name="name"]) button[type="submit"]').first.click()
    run.settle()
    if MARK_NAME not in json.dumps(run.state().get("settings", {}), ensure_ascii=False):
        raise AssertionError("tên hiển thị chưa vào /api/state")
    return "lưu tên hiển thị vào SQLite"


def flow_theme(run: Run) -> str:
    run.go("#/settings", 400)
    for btn, want in (("#theme-dark", "dark"), ("#theme-light", "light")):
        run.page.click(btn)
        run.page.wait_for_timeout(250)
        got = run.page.evaluate("() => document.documentElement.getAttribute('data-theme') || ''")
        if got != want:
            raise AssertionError(f"bấm {btn} nhưng data-theme = {got!r}")
    run.settle(500)
    return "tối → sáng"


def flow_motion(run: Run) -> str:
    run.go("#/settings", 400)
    for mode in ("subtle", "off", "full"):
        btn = f"#motion-{mode}"
        run.page.click(btn)
        run.page.wait_for_timeout(180)
        got = run.page.evaluate("() => ({ attr: document.documentElement.getAttribute('data-motion') || '', lvl: window.TA?.motion?.level?.() || '' })")
        if got["attr"] != mode:
            raise AssertionError(f"bấm {btn} nhưng data-motion = {got['attr']!r}")
    run.settle(600)
    if (run.state().get("settings") or {}).get("motion") != "full":
        raise AssertionError("settings.motion chưa lưu về /api/state")
    return "subtle → off → full"


def flow_export(run: Run, tmp: Path) -> str:
    run.go("#/settings", 400)
    with run.page.expect_download(timeout=20000) as d:
        run.page.click('button[data-action="export"]')
    dl = d.value
    out = tmp / (dl.suggested_filename or "sao-luu.json")
    dl.save_as(str(out))
    data = json.loads(out.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not any(k in json.dumps(data, ensure_ascii=False)[:50000] for k in ("vocab", "sessions")):
        raise AssertionError("tệp sao lưu không có dữ liệu học")
    return f"{dl.suggested_filename} · {out.stat().st_size} byte"


def find_exercise(st: dict, pred) -> dict | None:
    for e in st.get("exercises", []):
        if pred(e):
            return e
    return None


def flow_quiz(run: Run) -> str:
    st = run.state()
    ex = find_exercise(st, lambda e: "Part 5" in (e.get("title") or "") and any(q.get("options") for q in e.get("questions", [])))
    if not ex and run.standalone:
        ex = find_exercise(st, lambda e: any(q.get("options") for q in e.get("questions", [])))
    if not ex:
        raise AssertionError("không thấy bài Part 5 có lựa chọn (bài mẫu chưa được chép vào content/sessions/?)")
    run.go(f"#/quiz/{ex['id']}", 500)
    run.page.locator("#app-main button", has_text="Bắt đầu").first.click()
    run.page.wait_for_timeout(300)
    for i in range(60):
        if re.search(r"\d+/\d+ câu đúng", run.text()):
            break
        nxt = run.page.locator('#app-main button[data-action="next"]:visible')
        opts = run.page.locator("#app-main button.option:enabled")
        if nxt.count():
            nxt.first.click()
        elif opts.count():
            opts.nth(i % 2 if opts.count() > 1 else 0).click()
            run.page.locator('#app-main button[data-action="check"]').first.click()
        else:
            raise AssertionError("kẹt giữa bài: không có lựa chọn, không có nút tiếp")
        run.page.wait_for_timeout(220)
    m = re.search(r"(\d+)/(\d+) câu đúng", run.text())
    if not m:
        raise AssertionError("không thấy trang kết quả")
    run.settle()
    ex2 = find_exercise(run.state(), lambda e: e.get("id") == ex["id"])
    if not ex2 or not ex2.get("attempts"):
        raise AssertionError("lượt làm bài chưa vào /api/state")
    return f"{m.group(0)}; ghi {len(ex2.get('mistakes', []))} lỗi sai"


def flow_mistakes(run: Run) -> str:
    run.go("#/mistakes", 500)
    drill = run.page.locator('#app-main button[data-drill="5"]')
    if not drill.count() or not drill.first.is_enabled():
        if run.standalone:
            return "không có lỗi sai mở trong dữ liệu mẫu"
        raise AssertionError("nút Ôn xoáy 5 lỗi chưa bật sau khi làm sai")
    drill.first.click()
    run.page.wait_for_timeout(400)
    opts = run.page.locator("#app-main button.option")
    answered = 0
    if opts.count():
        opts.first.click()
        chk = run.page.locator('#app-main button[data-action="check"]')
        if chk.count():
            chk.first.click()
        answered = 1
    run.page.wait_for_timeout(250)
    # Thoát phiên ôn xoáy gọn gàng để ctx.guard của mistakes.js không chặn bước chuyển trang tiếp theo
    exit_btn = run.page.locator('#app-main [data-drill-exit]')
    if exit_btn.count() and exit_btn.first.is_visible():
        exit_btn.first.click()
        run.page.wait_for_timeout(250)
    back_btn = run.page.locator('#app-main [data-drill-back]')
    if back_btn.count() and back_btn.first.is_visible():
        back_btn.first.click()
        run.page.wait_for_timeout(200)
    run.settle(800)
    return f"mở phiên ôn xoáy; trả lời {answered} câu"


def flow_review(run: Run) -> str:
    run.go("#/review", 400)
    run.page.click('#app-main button[data-action="start"]')
    run.page.wait_for_timeout(300)
    head = run.text().split("\n")[0]
    run.page.click('#app-main button[data-action="flip"]')
    run.page.wait_for_timeout(250)
    run.page.locator("#app-main button", has_text="Nhớ").first.click()
    run.page.wait_for_timeout(350)
    after = run.text().split("\n")[0]
    if head == after:
        raise AssertionError(f"chấm thẻ xong mà vẫn ở {head!r}")
    run.settle()
    return f"{head} → {after}"


def flow_add_word(run: Run) -> str:
    run.go("#/vocab", 400)
    run.page.click('#app-main button[data-action="new"]')
    form = run.page.locator("form#vocab-form")
    form.wait_for(state="visible", timeout=5000)
    run.page.wait_for_timeout(600)
    word, meaning = form.locator('input[name="word"]'), form.locator('input[name="meaning"]')
    for _ in range(3):
        word.fill(MARK_WORD)
        meaning.fill(MARK_MEANING)
        run.page.wait_for_timeout(300)
        if word.input_value() == MARK_WORD and meaning.input_value() == MARK_MEANING:
            break
    else:
        raise AssertionError(f"không điền được hộp Thêm từ vựng: {word.input_value()!r} / {meaning.input_value()!r}")
    run.page.locator('[role="dialog"]').get_by_role("button", name="Thêm từ", exact=True).click()
    run.page.wait_for_timeout(350)
    # Nếu dữ liệu mẫu đã sẵn từ MARK_WORD, forms.js mở hộp xác nhận trùng từ ("Vẫn thêm")
    dup_ok = run.page.locator('dialog[open] button[value="ok"]')
    if dup_ok.count() and dup_ok.first.is_visible():
        dup_ok.first.click()
    form.wait_for(state="detached", timeout=5000)
    run.page.wait_for_timeout(250)
    run.settle()
    words = [v.get("word") for v in run.state().get("vocab", [])]
    if MARK_WORD not in words:
        raise AssertionError("từ mới chưa vào /api/state")
    return f"thêm từ {MARK_WORD!r}; sổ có {len(words)} từ"


def flow_note(run: Run) -> str:
    run.go("#/notes", 400)
    run.page.locator("#app-main button", has_text="Ghi chép mới").first.click()
    run.page.wait_for_timeout(300)
    run.page.fill('#app-main textarea[name="title"]', MARK_NOTE)
    run.page.fill('#app-main textarea[name="body"]', "Nội dung **kiểm thử** sau khi cài đặt.")
    run.page.locator('#app-main button[type="submit"]', has_text="Lưu").first.click()
    run.page.wait_for_timeout(400)
    run.settle()
    if MARK_NOTE not in json.dumps(run.state().get("notes", []), ensure_ascii=False):
        raise AssertionError("ghi chú chưa vào /api/state")
    return "tạo ghi chú Markdown"


def flow_mindmap(run: Run) -> str:
    """Sửa mindmap ngay trên sơ đồ: thêm, gõ chữ, kéo thành ý con, kéo đổi thứ tự, hoàn tác, lưu."""
    pg = run.page
    code = "mindmap\n  root((Part 5))\n    Từ loại\n      Danh từ\n    Chia thì"
    nid = pg.evaluate(
        "(b) => { let id; TA.store.update((s) => { id = TA.notes.add(s, { title: 'E2E mindmap', body: b }).id; }); return id; }",
        f"```mermaid\n%% title: E2E\n{code}\n```",
    )
    run.go(f"#/notes?id={nid}", 600)
    pg.locator('[data-mm-action="edit"]').first.click()
    pg.wait_for_selector("dialog.mm-studio-dialog[open] .mm-node")

    def center(label: str, part: float = 0.5):
        b = pg.locator(f'.mm-node[aria-label="{label}"] rect:not(.mm-node__ring)').bounding_box()
        return b["x"] + b["width"] / 2, b["y"] + b["height"] * part

    def drag(a: str, b: str, part: float = 0.5):
        x, y = center(a)
        u, v = center(b, part)
        pg.mouse.move(x, y)
        pg.mouse.down()
        pg.mouse.move(x + 10, y + 4)
        pg.mouse.move(u, v, steps=8)
        pg.mouse.up()
        pg.wait_for_timeout(120)

    def expect(want: str, step: str):
        got = pg.input_value("[data-mm-code]")
        if got != want:
            raise AssertionError(f"{step}: {got!r}")

    pg.locator('.mm-node[aria-label="Từ loại"]').click()
    pg.click('[data-mm-act="child"]')
    pg.keyboard.type("adj (tính từ)")
    pg.keyboard.press("Enter")
    expect('mindmap\n  root((Part 5))\n    Từ loại\n      Danh từ\n      ["adj (tính từ)"]\n    Chia thì', "thêm ý con")
    drag("Chia thì", "Danh từ")
    expect('mindmap\n  root((Part 5))\n    Từ loại\n      Danh từ\n        Chia thì\n      ["adj (tính từ)"]', "kéo thành ý con")
    drag("adj (tính từ)", "Danh từ", 0.05)
    want = 'mindmap\n  root((Part 5))\n    Từ loại\n      ["adj (tính từ)"]\n      Danh từ\n        Chia thì'
    expect(want, "kéo đổi thứ tự")
    pg.keyboard.press("Delete")
    pg.keyboard.press("Control+z")
    expect(want, "xoá rồi hoàn tác")
    pg.click("[data-mm-commit]")
    pg.wait_for_timeout(300)
    run.settle()
    body = next((n["body"] for n in run.state().get("notes", []) if n.get("id") == nid), "")
    if want not in body:
        raise AssertionError(f"ghi chép chưa nhận sơ đồ: {body!r}")
    return "sửa mindmap bằng bấm và kéo thả"


def flow_exam(run: Run) -> str:
    ex = find_exercise(run.state(), lambda e: (e.get("kind") == "mock" or bool(e.get("exam"))) and bool(e.get("questions")))
    if not ex:
        if run.standalone:
            return "bỏ qua (dữ liệu tạm độc lập chưa có đề thi thử có bộ câu hỏi)"
        raise AssertionError("không thấy đề thi thử mẫu")
    run.go(f"#/exam/{ex['id']}", 500)
    start_btn = run.page.locator("#app-main button", has_text=re.compile("Vào phòng thi|Tiếp tục|Làm lại"))
    if not start_btn.count():
        if run.standalone:
            return "bỏ qua (đề thi thử mẫu không có nút bắt đầu)"
        raise AssertionError("không thấy nút Vào phòng thi")
    start_btn.first.click()
    run.page.wait_for_timeout(500)

    def bubble_all():
        for q in run.page.eval_on_selector_all('#app-main button.exam-bubble[data-opt="0"]', "bs => bs.map(b => b.dataset.answer)"):
            loc = run.page.locator(f'#app-main button.exam-bubble[data-answer="{q}"][data-opt="0"]')
            if loc.count():
                try:
                    loc.first.click(timeout=2000)
                except Exception:
                    pass

    bubble_all()
    for _ in range(40):
        nxt = run.page.locator('#app-main button[data-cmd="next"]')
        if not nxt.count():
            break
        nxt.first.click()
        run.page.wait_for_timeout(200)
        bubble_all()
    run.page.locator('#app-main button[data-cmd="ask"]').first.click()
    run.page.wait_for_timeout(400)
    confirm = run.page.locator(
        'dialog[open] button, [role="dialog"] button, [role="alertdialog"] button, #app-main button',
        has_text=re.compile("^(Nộp bài|Finish|Submit|Kết thúc|Đồng ý)", re.I),
    )
    if confirm.count():
        confirm.last.click()
        run.page.wait_for_timeout(600)
    run.settle()
    ex2 = find_exercise(run.state(), lambda e: e.get("id") == ex["id"])
    if not ex2 or not ex2.get("attempts"):
        raise AssertionError(f"nộp bài chưa ghi lượt thi; trang: {run.text()[:160]!r}")
    return f"nộp đề thi thử; {len(ex2.get('attempts', []))} lượt"


def flow_exam_keyboard(run: Run) -> str:
    """Đề mẫu: menu Luyện theo Part bấm được hết, phòng thi dùng được bằng bàn phím và có báo cho trình đọc màn hình."""
    page = run.page
    exam_id = page.evaluate("() => { let id; TA.store.update((s) => { id = TA.sampleExam.add(s).id; }); return id; }")
    try:
        run.go("#/", 200)
        run.go("#/de-sach", 500)
        page.evaluate("() => document.querySelectorAll('.toast').forEach((t) => t.remove())")
        page.locator(".exam-card", has_text="Đề mẫu").locator("[data-menu-toggle]", has_text="Luyện theo Part").click()
        page.wait_for_timeout(300)
        hidden = page.evaluate("""() => [...document.querySelectorAll('.menu:not([hidden]) .menu__item')].filter((a) => {
          a.scrollIntoView({ block: 'nearest' });
          const b = a.getBoundingClientRect();
          return !a.contains(document.elementFromPoint(b.left + 20, b.top + b.height / 2));
        }).map((a) => a.innerText)""")
        if hidden:
            raise AssertionError(f"mục menu bị che: {hidden}")
        page.keyboard.press("Escape")

        run.go(f"#/exam/{exam_id}?mode=luyen&scope=5", 500)
        page.locator("#app-main button", has_text="Vào phòng thi").first.click()
        page.wait_for_timeout(400)
        for _ in range(3):
            if page.locator("[data-answer]").count():
                break
            page.keyboard.press("Enter")
            page.wait_for_timeout(300)
        stops, groups = page.evaluate("""() => [[...document.querySelectorAll('[data-answer]')].filter((b) => b.tabIndex >= 0).length,
          document.querySelectorAll('[role=radiogroup]').length]""")
        if stops != groups:
            raise AssertionError(f"{groups} câu nhưng có {stops} điểm dừng Tab")
        for _ in range(60):
            page.keyboard.press("Tab")
            if page.evaluate("() => document.activeElement.matches('[data-answer]')"):
                break
        page.keyboard.press("ArrowRight")
        page.keyboard.press("Enter")
        page.wait_for_timeout(250)
        picked = page.evaluate("() => [...document.querySelectorAll('[data-answer][aria-checked=true]')].map((b) => b.dataset.opt)")
        said = page.evaluate("() => [...document.querySelectorAll('[aria-live], [role=status]')].map((e) => e.textContent).join(' | ')")
        if picked != ["1"] or "Đã chọn B" not in said:
            raise AssertionError(f"mũi tên rồi Enter phải chọn B và báo; đã chọn {picked}, báo {said[:160]!r}")
        # Thanh trên ở điện thoại và cửa sổ hẹp: không nút nào bị ô khác đè (bấm đúng giữa nút phải trúng nút đó)
        size = page.viewport_size
        for width in (320, 360, 390, 700, 960):
            page.set_viewport_size({"width": width, "height": 700})
            page.wait_for_timeout(120)
            covered = page.evaluate("""() => [...document.querySelectorAll('.exam-bar button')].filter((b) => {
              const r = b.getBoundingClientRect();
              return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
            }).map((b) => b.textContent.trim())""")
            if covered:
                raise AssertionError(f"thanh trên phòng thi rộng {width} px: nút bị che {covered}")
        page.set_viewport_size(size)
        page.wait_for_timeout(120)
        page.locator('[data-cmd="ask"]').first.focus()
        page.keyboard.press("Enter")
        page.locator("[data-exam-dialog]").wait_for(timeout=3000)
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        if not page.evaluate("() => document.activeElement.matches('[data-cmd=\"ask\"]')"):
            raise AssertionError("đóng hộp Nộp bài, con trỏ phải về nút Finish test")
    finally:
        run.go("#/", 300)
        page.evaluate("(id) => TA.store.update((s) => { s.exercises = s.exercises.filter((e) => e.id !== id); })", exam_id)
        run.settle(700)
    return "menu Part không bị che; mũi tên, Enter, lời báo đúng; đóng hộp Nộp bài về nút Finish test"


def flow_focus(run: Run) -> str:
    """Bấm nút bằng bàn phím làm trang vẽ lại: con trỏ phải ở lại chỗ vừa bấm, không về đầu trang."""
    page = run.page
    note_id = page.evaluate(
        "(b) => { let id; TA.store.update((s) => { id = TA.notes.add(s, { title: 'E2E checklist', body: b }).id; }); return id; }",
        "- [ ] một\n- [ ] hai\n- [ ] ba",
    )
    try:
        run.go(f"#/notes?id={note_id}", 600)
        page.locator("[data-check-toggle]").nth(1).focus()
        page.keyboard.press("Space")
        page.wait_for_timeout(500)
        at = page.evaluate("() => [...document.querySelectorAll('[data-check-toggle]')].indexOf(document.activeElement)")
        if at != 1:
            raise AssertionError(f"tích ô thứ hai xong, con trỏ phải ở lại ô đó; đang ở {page.evaluate('() => document.activeElement.outerHTML.slice(0, 120)')}")
    finally:
        run.go("#/", 300)
        page.evaluate("(id) => TA.store.update((s) => { s.notes = s.notes.filter((n) => n.id !== id); })", note_id)
        run.settle(700)
    return "con trỏ ở lại sau khi trang vẽ lại"


def flow_read_select(run: Run) -> str:
    """Chế độ Đọc của ghi chép: nhấp đúp một từ thì chọn từ và tạo được thẻ, không nhảy sang Viết."""
    page = run.page
    note_id = page.evaluate(
        "(b) => { let id; TA.store.update((s) => { id = TA.notes.add(s, { title: 'E2E đọc', body: b }).id; }); return id; }",
        "We should reimburse the travel costs today.",
    )
    try:
        run.go(f"#/notes?id={note_id}", 600)
        x, y = page.evaluate("""() => {
          const t = document.querySelector('[data-note-preview] p').firstChild;
          const r = document.createRange();
          const i = t.data.indexOf('reimburse');
          r.setStart(t, i); r.setEnd(t, i + 9);
          const b = r.getBoundingClientRect();
          return [b.x + b.width / 2, b.y + b.height / 2];
        }""")
        page.mouse.dblclick(x, y)
        page.wait_for_timeout(400)
        picked = page.evaluate("() => getSelection().toString().trim()")
        if picked != "reimburse" or not page.locator("[data-note-preview]").is_visible():
            raise AssertionError(f"nhấp đúp phải chọn từ và ở lại chế độ Đọc; đang chọn {picked!r}")
        page.locator("[data-note-to-card]").click()
        page.locator("#vocab-form").wait_for(timeout=3000)
        word, example = page.evaluate("() => { const f = document.getElementById('vocab-form').elements; return [f.word.value, f.example.value]; }")
        if [word, example] != ["reimburse", "We should reimburse the travel costs today."]:
            raise AssertionError(f"thẻ phải lấy từ và câu đang bôi đen: {word!r}, {example!r}")
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
    finally:
        run.go("#/", 300)
        page.evaluate("(id) => TA.store.update((s) => { s.notes = s.notes.filter((n) => n.id !== id); })", note_id)
        run.settle(700)
    return "nhấp đúp chọn từ, tạo thẻ từ chế độ Đọc"


def flow_dictation(run: Run) -> str:
    st = run.state()
    local = [d for d in st.get("dictations", []) if not (d.get("media") or {}).get("videoId") and not d.get("youtubeId")]
    if not local:
        if run.standalone:
            return "bỏ qua (dữ liệu tạm độc lập chưa có bài chép chính tả tệp nghe)"
        raise AssertionError("không thấy bài chép chính tả có tệp nghe")
    run.go(f"#/dictation/{local[0]['id']}", 500)
    run.page.locator('#app-main button[type="submit"]', has_text="Bắt đầu").first.click()
    run.page.wait_for_timeout(400)
    run.page.locator("#app-main textarea").first.fill("we still need to check the venue")
    run.page.locator('#app-main button[data-action="check"]').first.click()
    run.page.wait_for_timeout(400)
    run.settle(800)
    return "nghe, gõ, kiểm tra câu 1"


def flow_visual_dict(run: Run) -> str:
    run.go("#/visual-dict", 500)
    txt = run.text()
    if len(txt.strip()) < 30:
        raise AssertionError("trang #/visual-dict trống")
    has_controls = run.page.locator('#app-main [data-vd-import], #app-main [data-vd-retry], #app-main .vd-page').count()
    if not has_controls:
        raise AssertionError("không thấy điều khiển nhập gói / kiểm tra lại / trang sách trên #/visual-dict")
    retry_btn = run.page.locator('#app-main [data-vd-retry]')
    if retry_btn.count() and retry_btn.first.is_visible():
        retry_btn.first.click()
        run.page.wait_for_timeout(300)
    sw_iw = run.page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    if sw_iw[0] > sw_iw[1]:
        raise AssertionError(f"#/visual-dict tràn ngang: {sw_iw[0]}>{sw_iw[1]}")
    return "mở #/visual-dict, kiểm điều khiển & 0 lỗi"


def sw_status(run: Run) -> dict:
    return run.page.evaluate("() => fetch('/api/sw-status', { credentials: 'same-origin' }).then((r) => r.json())")


def room_narrow(run: Run, exam_id: str) -> None:
    """Đang làm bài (xem thử, không ghi âm) ở cửa sổ hẹp: thanh trên cùng không đẩy trang tràn ngang."""
    page = run.page.context.new_page()   # tab riêng: đóng tab là rời phòng, không gặp hộp hỏi rời bài
    try:
        page.set_viewport_size({"width": 375, "height": 812})
        page.goto(run.base + f"/#/sw/speaking/{quote(exam_id, safe='')}?preview=1&q=3&directions=0")
        page.locator("[data-sw-sp-begin]").click(timeout=20000)
        page.locator(".sw-room__bar-right").wait_for(timeout=10000)
        page.wait_for_timeout(600)
        for width in (320, 375, 600):
            page.set_viewport_size({"width": width, "height": 812})
            page.wait_for_timeout(150)
            over = page.evaluate("() => document.documentElement.scrollWidth - innerWidth")
            if over > 0:
                raise AssertionError(f"phòng Nói tràn ngang {over} px ở cửa sổ {width} px")
    finally:
        page.close()


def flow_sw_queue(run: Run) -> str:
    """Luyện nối tiếp (#/sw/practice): chọn 2 đề sẵn sàng ở thư viện, đổi thứ tự, vào phòng thấy "Đề 1 trên 2",
    bỏ một đề, rồi vào phòng theo đường cũ (không cờ queue) không thấy nhãn nào. Không nộp bài (đồng hồ thật)."""
    page = run.page
    page.evaluate("() => { try { sessionStorage.clear(); } catch {} }")
    run.go("#/sw", 700)
    page.locator("[data-sw-exam-list]").wait_for(timeout=15000)
    toggle = page.locator("[data-sw-pick-toggle]")
    toggle.click()
    boxes = page.locator("[data-sw-pick]:not([disabled])")
    if boxes.count() < 2:
        toggle.click()  # không đủ 2 đề sẵn sàng: bỏ qua, không phải lỗi của tính năng
        return "bỏ qua: thư viện chưa có 2 đề sẵn sàng"
    ids = page.eval_on_selector_all("[data-sw-pick]:not([disabled])", "els => els.map((e) => e.dataset.swPick)")[:2]
    start = page.locator("[data-sw-pick-start]")
    if not start.is_disabled():
        raise AssertionError("nút Bắt đầu phải tắt khi chưa chọn đề nào")
    for i in ids:
        page.locator(f'[data-sw-pick="{i}"]').check()
    if "Đã chọn 2 đề" not in page.inner_text("[data-sw-pick-count]"):
        raise AssertionError("thanh dưới phải ghi Đã chọn 2 đề")
    start.click()
    page.locator("[data-sw-queue-item]").first.wait_for(timeout=8000)
    if page.locator("[data-sw-queue-item]").count() != 2:
        raise AssertionError("trang #/sw/practice phải liệt kê 2 đề")
    page.locator(f'[data-sw-queue-down="{ids[0]}"]').click()
    first = page.eval_on_selector("[data-sw-queue-item]", "e => e.dataset.swQueueItem")
    if first != ids[1]:
        raise AssertionError("đổi thứ tự không có hiệu lực")
    page.locator("[data-sw-queue-go]").click()
    page.locator("[data-sw-queue-pos]:not([hidden])").wait_for(timeout=15000)
    label = page.inner_text("[data-sw-queue-pos]")
    if label != "Đề 1 trên 2":
        raise AssertionError(f"nhãn phòng luyện sai: {label!r}")
    run.go("#/sw/practice", 600)
    page.locator(f'[data-sw-queue-remove="{ids[0]}"]').click()
    if page.locator("[data-sw-queue-item]").count() != 1:
        raise AssertionError("bỏ đề không có hiệu lực")
    first_id = page.eval_on_selector("[data-sw-queue-item]", "e => e.dataset.swQueueItem")
    kind_path = f"#/sw/writing/{quote(first_id, safe='')}/practice" if first_id.startswith("writing:") else f"#/sw/speaking/{quote(first_id, safe='')}"
    run.go(kind_path, 900)  # đường cũ: một đề, không cờ queue
    if page.locator("[data-sw-queue-pos]:not([hidden])").count():
        raise AssertionError("vào phòng theo đường cũ không được hiện nhãn nối tiếp")
    run.go("#/sw/practice", 600)
    page.locator("[data-sw-queue-clear]").click()
    page.locator("dialog[open] button[value=ok]").click()
    page.locator("[data-sw-queue-empty]").wait_for(timeout=5000)
    return "chọn 2 đề, đổi thứ tự, phòng hiện Đề 1 trên 2, bỏ đề, đường cũ không đổi, xoá danh sách"


def flow_sw(run: Run, engine: bool) -> str:
    run.go("#/sw", 500)
    st = sw_status(run)
    if st.get("state") not in ("missing", "stopped", "error", "starting", "ready"):
        raise AssertionError(f"trạng thái lạ: {st}")

    # Tự nhận diện khi bộ máy đã sẵn sàng (chạy trong môi trường đã dựng engine/.venv)
    effective_engine = engine or st.get("state") == "ready"
    if not effective_engine:
        # Vẫn kiểm route POST /api/sw-restart không gây lỗi 500
        rst_code = run.page.evaluate(
            "() => fetch('/api/sw-restart', { method: 'POST', credentials: 'same-origin', headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.status)"
        )
        if rst_code >= 500:
            raise AssertionError(f"POST /api/sw-restart trả {rst_code}")
        return f"trang #/sw mở được, bộ máy: {st.get('state')}, sw-restart HTTP {rst_code}"

    deadline = time.time() + 240
    while time.time() < deadline:
        st = sw_status(run)
        if st.get("state") == "ready":
            break
        if st.get("state") == "error":
            raise AssertionError(f"bộ máy báo lỗi: {st.get('message')}")
        run.page.wait_for_timeout(1000)
    if st.get("state") != "ready":
        raise AssertionError(f"bộ máy chưa sẵn sàng sau 240 giây: {st}")

    code = run.page.evaluate(
        "() => fetch('/api/sw/sessions', { credentials: 'same-origin', headers: { 'X-Nhip': '1' } }).then((r) => r.status)"
    )
    if code >= 400:
        raise AssertionError(f"/api/sw/sessions trả {code}")

    for r in ("#/sw", "#/sw?tab=attempts", "#/sw?tab=overview"):
        run.go(r, 700)

    # Kiểm phòng luyện Speaking & Writing (chế độ tự luyện ?self=1) nếu có đề sẵn trong thư viện (/api/sw/exams)
    exams_data = run.page.evaluate(
        "() => fetch('/api/sw/exams', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : null).catch(() => null)"
    )
    visited_rooms: list[str] = []
    all_exams = exams_data.get("exams") if isinstance(exams_data, dict) else (exams_data if isinstance(exams_data, list) else [])
    if isinstance(all_exams, list):
        sp_exam = next((e for e in all_exams if isinstance(e, dict) and e.get("id") and e.get("kind") != "writing" and e.get("ready", True)), None)
        if sp_exam:
            run.go(f"#/sw/speaking/{sp_exam['id']}?self=1", 600)
            visited_rooms.append("speaking")
            room_narrow(run, sp_exam["id"])
        wr_exam = next((e for e in all_exams if isinstance(e, dict) and e.get("id") and e.get("kind") == "writing" and e.get("ready", True)), None)
        if wr_exam:
            run.go(f"#/sw/writing/{wr_exam['id']}?self=1", 600)
            visited_rooms.append("writing")

    queue_note = flow_sw_queue(run)

    # Kiểm nút Khởi động lại bộ máy trên #/sw
    run.go("#/sw", 500)
    restart_btn = run.page.locator('#app-main [data-sw-restart]')
    restarted_ok = False
    if restart_btn.count() and restart_btn.first.is_visible():
        restart_btn.first.click()
        r_deadline = time.time() + 60
        while time.time() < r_deadline:
            run.page.wait_for_timeout(500)
            st2 = sw_status(run)
            if st2.get("state") == "ready":
                restarted_ok = True
                break
            if st2.get("state") == "error":
                raise AssertionError(f"khởi động lại bộ máy báo lỗi: {st2.get('message')}")
        if not restarted_ok:
            raise AssertionError("bấm Khởi động lại bộ máy nhưng không quay về ready trong 60s")

    return f"bộ máy {st.get('version') or ''} sẵn sàng; /api/sw/sessions {code}; rooms={visited_rooms}; restart={restarted_ok}; nối tiếp: {queue_note}"


def flow_chaos(run: Run, ctx) -> str:
    """Kịch bản Playwright Chaos/Persona: offline outbox, zoom 200% bấm đúp, đa tab, emoji+20k+XSS, 0-byte."""
    # 1. Offline → lưu cất vào outbox → online tự đồng bộ lại
    run.suppress_network_errors = True
    ctx.set_offline(True)
    run.page.evaluate(
        """() => {
          TA.store.update((s) => {
            s.vocab.push({ id: 'chaos-off-1', word: 'resilience', meaning: 'khả năng phục hồi', date: TA.util.todayISO() });
          });
          TA.store.saveNow();
        }"""
    )
    run.page.wait_for_timeout(700)
    # Mỗi cửa sổ một khoá 'nhip-toeic:outbox:<mã cửa sổ>' (js/core/remote.js); 'outbox-bo-qua' là bản bị thay, không tính
    has_outbox = run.page.evaluate(
        "() => Object.keys(localStorage).some((k) => k === 'nhip-toeic:outbox' || k.startsWith('nhip-toeic:outbox:'))"
    )
    ctx.set_offline(False)
    run.page.evaluate("() => { window.dispatchEvent(new Event('online')); TA.store.saveNow(); }")
    run.settle(1400)
    run.suppress_network_errors = False
    if not has_outbox:
        raise AssertionError("chaos offline: không thấy nhip-toeic:outbox khi mất kết nối")
    st_after = run.state()
    if not any(v.get("id") == "chaos-off-1" for v in st_after.get("vocab", [])):
        raise AssertionError("chaos offline: từ lưu lúc mất mạng chưa đồng bộ lên SQLite sau khi có mạng lại")

    # 2. Người lớn tuổi Zoom 200% (1366x768 @ 200% -> 683x384) + bấm đúp
    run.page.set_viewport_size({"width": 683, "height": 384})
    for r in ("#/settings", "#/vocab", "#/mistakes"):
        run.go(r, 250)
        sw, iw = run.page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
        if sw > iw:
            raise AssertionError(f"chaos zoom 200% tràn ngang ở {r}: {sw}>{iw}")
    # Bấm đúp nút chủ đề không sinh lỗi
    run.go("#/settings", 250)
    run.page.locator("#theme-light").dblclick()
    run.page.wait_for_timeout(200)
    run.page.set_viewport_size({"width": 1366, "height": 900})

    # 3. Đa tab: mở tab 2, thêm từ mới, kiểm /api/state nhận cả 2
    tab2 = ctx.new_page()
    try:
        tab2.goto(f"{run.base}/#/vocab", wait_until="networkidle")
        tab2.wait_for_function("() => Boolean(window.TA && window.TA.store)")
        tab2.evaluate(
            """() => {
              TA.store.update((s) => {
                s.vocab.push({ id: 'chaos-tab2', word: 'synchronize', meaning: 'đồng bộ đa tab', date: TA.util.todayISO() });
              });
              TA.store.saveNow();
            }"""
        )
        tab2.wait_for_timeout(1000)
    finally:
        tab2.close()
    if not any(v.get("id") == "chaos-tab2" for v in run.state().get("vocab", [])):
        raise AssertionError("chaos đa tab: thay đổi từ tab 2 chưa lưu vào /api/state")

    # 4. Emoji + 20.000 ký tự + XSS payload
    xss_and_big = "🚀👨‍👩‍👧‍👦🇻🇳 <img src=x onerror=\"window.__nhipXss=1\"><script>window.__nhipXss=2</script> " + ("TOEIC chaos test paragraph. " * 720)
    run.page.evaluate(
        """(body) => {
          TA.store.update((s) => {
            s.notes.push({ id: 'chaos-20k', kind: 'note', date: TA.util.todayISO(), title: 'Chaos 20k 🚀', body });
          });
          TA.store.saveNow();
        }""",
        xss_and_big,
    )
    run.settle(1200)
    run.go("#/notes", 400)
    xss_ran = run.page.evaluate("() => Boolean(window.__nhipXss)")
    if xss_ran:
        raise AssertionError("chaos XSS: mã độc trong ghi chú đã bị thực thi!")
    saved_note = next((n for n in run.state().get("notes", []) if n.get("id") == "chaos-20k"), None)
    if not saved_note or len(saved_note.get("body", "")) < 20000:
        raise AssertionError("chaos 20k: nội dung 20.000 ký tự không được giữ nguyên trong SQLite")

    # 5. Tệp 0-byte trên #/tai-len
    run.go("#/tai-len", 350)
    file_in = run.page.locator('#app-main input[type="file"]')
    if file_in.count():
        file_in.first.set_input_files({"name": "rong.txt", "mimeType": "text/plain", "buffer": b""})
        run.page.wait_for_timeout(300)

    return "offline outbox + zoom 200% dblclick + đa tab + emoji/20k/XSS + 0-byte"


def flow_reload(run: Run) -> str:
    run.page.reload(wait_until="networkidle")
    run.page.wait_for_function("() => Boolean(window.TA && window.TA.store && window.TA.router)")
    run.go("#/settings", 500)
    val = run.page.input_value('input[name="name"]')
    if val != MARK_NAME:
        raise AssertionError(f"tải lại trang mất tên hiển thị ({val!r})")
    return "tải lại trang: dữ liệu còn nguyên"


def check_after_restart(run: Run) -> str:
    st = run.state()
    blob = json.dumps(st, ensure_ascii=False)
    missing = [m for m in (MARK_NAME, MARK_NOTE, MARK_WORD) if m not in blob]
    done = [e for e in st.get("exercises", []) if e.get("attempts")]
    if missing or not done:
        raise AssertionError(f"thiếu sau khi khởi động lại: {missing} {'' if done else '+ lượt làm bài'}")
    run.go("#/notes", 500)
    # Máy ảo của CI có lúc vẽ khung hình đầu rất chậm: chờ tới 5 s, kèm trang đang hiện để biết là chậm hay mất dữ liệu
    deadline = time.monotonic() + 5
    while MARK_NOTE not in run.text():
        if time.monotonic() > deadline:
            shown = run.page.evaluate("() => (document.querySelector('#app-main .page') || { dataset: {} }).dataset.page || ''")
            raise AssertionError(f"trang Ghi chú không hiện ghi chú đã tạo (đang hiện trang: {shown!r})")
        run.page.wait_for_timeout(200)
    return f"còn tên, ghi chú, từ mới, {len(done)} bài đã làm"


def main() -> int:
    ap = argparse.ArgumentParser(description="Kiểm thử tính năng Nhịp qua trình duyệt (cài đặt, #/visual-dict, #/sw/*, Chaos)")
    ap.add_argument("--url", default="", help="URL máy chủ đang chạy (bỏ trống sẽ tự mở server tạm)")
    ap.add_argument("--giai-doan", default="dau", choices=["dau", "sau-khoi-dong-lai"])
    ap.add_argument("--noi-viet", action="store_true", help="bộ máy Nói & Viết đã cài: chờ sẵn sàng và kiểm #/sw")
    ap.add_argument("--chi-noi-viet", action="store_true", help="chỉ kiểm Nói & Viết (sau khi vừa cài bộ máy)")
    ap.add_argument("--json", default="", help="ghi kết quả đầy đủ ra tệp JSON")
    args = ap.parse_args()

    from playwright.sync_api import sync_playwright

    proc = None
    tmp_data = None
    standalone = not bool(args.url.strip())
    base = args.url.rstrip("/")

    if standalone:
        port = pick_free_port()
        tmp_data = ROOT / ".tmp" / f"features-e2e-{os.getpid()}-{port}"
        tmp_data.mkdir(parents=True, exist_ok=True)
        base = f"http://127.0.0.1:{port}"
        proc = subprocess.Popen(
            ["node", "tools/server.mjs", "--data", str(tmp_data), "--port", str(port)],
            cwd=str(ROOT),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    tmp = Path(args.json).resolve().parent if args.json else (tmp_data or (ROOT / ".tmp" / "features-e2e-out"))
    tmp.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    channel = ""
    steps: list[dict] = []
    pages = 0

    try:
        if proc is not None:
            wait_server(base)

        with sync_playwright() as p:
            browser, channel = launch_browser(p)
            try:
                ctx = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
                page = ctx.new_page()
                run = Run(page, base, tmp / "anh-truot", standalone=standalone)
                if not run.step("mo-ung-dung", lambda: open_app(run)):
                    pass
                elif args.chi_noi_viet:
                    run.step("noi-viet", lambda: flow_sw(run, True))
                elif args.giai_doan == "sau-khoi-dong-lai":
                    run.step("du-lieu-sau-khoi-dong-lai", lambda: check_after_restart(run))
                else:
                    routes = STATIC_ROUTES + discover(run)
                    pages = len(routes)
                    run.step("quet-trang", lambda: sweep(run, routes))
                    run.step("ho-so", lambda: flow_profile(run))
                    run.step("giao-dien-sang-toi", lambda: flow_theme(run))
                    run.step("chuyen-dong-3-muc", lambda: flow_motion(run))
                    run.step("xuat-sao-luu", lambda: flow_export(run, tmp))
                    run.step("lam-bai-part5", lambda: flow_quiz(run))
                    run.step("so-loi-sai-on-xoay", lambda: flow_mistakes(run))
                    run.step("on-the", lambda: flow_review(run))
                    run.step("them-tu", lambda: flow_add_word(run))
                    run.step("ghi-chu", lambda: flow_note(run))
                    run.step("mindmap", lambda: flow_mindmap(run))
                    run.step("con-tro-ban-phim", lambda: flow_focus(run))
                    run.step("doc-chon-tu", lambda: flow_read_select(run))
                    run.step("thi-thu", lambda: flow_exam(run))
                    run.step("thi-ban-phim", lambda: flow_exam_keyboard(run))
                    run.step("chep-chinh-ta", lambda: flow_dictation(run))
                    run.step("tu-dien-hinh-anh", lambda: flow_visual_dict(run))
                    run.step("noi-viet", lambda: flow_sw(run, args.noi_viet))
                    run.step("chaos-persona", lambda: flow_chaos(run, ctx))
                    run.step("tai-lai-trang", lambda: flow_reload(run))
                run.settle(600)
                steps = run.steps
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

    ok = bool(steps) and all(s["ok"] for s in steps)
    summary = {
        "ok": ok,
        "giai_doan": "noi-viet" if args.chi_noi_viet else args.giai_doan,
        "trinh_duyet": channel,
        "so_trang": pages,
        "giay": round(time.perf_counter() - t0, 1),
        "buoc": steps,
    }
    if args.json:
        Path(args.json).write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
