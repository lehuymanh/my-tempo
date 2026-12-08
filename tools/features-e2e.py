"""Kiểm thử tính năng của Nhịp qua trình duyệt thật (Playwright của engine/.venv), dùng cho kiểm thử cài đặt.

  engine/.venv/Scripts/python.exe tools/features-e2e.py --url http://127.0.0.1:5180 [--giai-doan dau|sau-khoi-dong-lai]
      [--noi-viet] [--chi-noi-viet] [--json <tệp>]

tools/install-e2e.mjs gọi tệp này sau khi cài gói vào máy và chép các bài mẫu content/examples/ vào content/sessions/.

- Giai đoạn "dau": quét mọi trang (sáng, tối × 1366, 375 px: 0 lỗi console, 0 lỗi trang, 0 HTTP >= 400, 0 yêu cầu mạng lạ,
  0 tràn ngang), rồi chạy các luồng chính bằng thao tác thật: hồ sơ, giao diện sáng/tối, xuất sao lưu, làm bài Part 5, sổ lỗi
  sai và ôn xoáy, ôn thẻ, thêm từ, ghi chú, phòng thi thử, chép chính tả, Nói & Viết, tải lại trang vẫn còn dữ liệu.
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
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

STATIC_ROUTES = [
    "#/", "#/calendar", "#/practice", "#/vocab", "#/review", "#/mistakes", "#/notes", "#/progress", "#/settings",
    "#/dictation", "#/dictation/new", "#/sw", "#/method", "#/nguon", "#/tai-len", "#/mock/new",
]
SESSION_TABS = ["lesson", "notes", "vocab", "exercises", "dictation", "reflection"]
VIEWPORTS = [("1366x768", 1366, 768), ("375x812", 375, 812)]
THEMES = ["light", "dark"]
ALLOWED_EXTERNAL_HOSTS = {"fonts.googleapis.com", "fonts.gstatic.com"}

# Dấu vết giai đoạn đầu ghi vào dữ liệu, giai đoạn sau khởi động lại tìm lại
MARK_NAME = "Người kiểm thử"
MARK_NOTE = "Ghi chú kiểm thử cài đặt"
MARK_WORD = "reimburse"
MARK_MEANING = "hoàn trả chi phí (kiểm thử)"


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

    def __init__(self, page, base: str, shots: Path | None = None):
        self.page = page
        self.base = base
        self.shots = shots
        self.errors: list[str] = []
        self.steps: list[dict] = []
        page.on("console", lambda m: self.errors.append(f"console: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))
        page.on("response", self._on_response)
        page.on("request", self._on_request)
        page.on("dialog", lambda d: d.accept())

    def _on_response(self, res):
        if res.status >= 400 and res.url.startswith(self.base):
            self.errors.append(f"HTTP {res.status} {res.url[len(self.base):]}")

    def _on_request(self, req):
        url = req.url
        if url.startswith((self.base, "data:", "blob:", "about:")):
            return
        if (urlparse(url).hostname or "").lower() not in ALLOWED_EXTERNAL_HOSTS:
            self.errors.append(f"mạng ngoài: {url[:120]}")

    def step(self, name: str, fn) -> bool:
        self.errors.clear()
        t0 = time.perf_counter()
        detail, ok = "", True
        try:
            detail = fn() or ""
        except Exception as exc:
            ok, detail = False, f"{type(exc).__name__}: {' '.join(str(exc).split())[:1200]}"
        self.page.wait_for_timeout(150)
        errs = list(dict.fromkeys(self.errors))
        if errs:
            ok = False
        if not ok and self.shots:
            # Ảnh màn hình lúc trượt, để đọc lại trên CI (artifact) mà không phải chạy lại
            try:
                self.shots.mkdir(parents=True, exist_ok=True)
                self.page.screenshot(path=str(self.shots / f"truot-{len(self.steps) + 1:02d}-{name}.png"), full_page=True)
            except Exception:
                pass
        if not ok:
            # Đóng hộp thoại còn mở để bước sau không bị che (một bước trượt không kéo theo các bước khác)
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
    if not ex:
        raise AssertionError("không thấy bài Part 5 có lựa chọn (bài mẫu chưa được chép vào content/sessions/?)")
    run.go(f"#/quiz/{ex['id']}", 500)
    run.page.locator("#app-main button", has_text="Bắt đầu").first.click()
    run.page.wait_for_timeout(300)
    for i in range(60):
        if re.search(r"\d+/\d+ câu đúng", run.text()):
            break
        # Sau "Kiểm tra", các lựa chọn bị khoá và hiện "Câu tiếp" / "Xem kết quả" (data-action="next")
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
    # Hộp trượt ra rồi tự đặt con trỏ vào ô "Từ" (data-autofocus): gõ trước lúc đó thì chữ của ô "Nghĩa" lọt vào ô "Từ".
    # Chờ hộp mở xong, điền, rồi kiểm lại từng ô (như người dùng nhìn lại trước khi bấm Thêm từ).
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
    run.page.wait_for_timeout(400)
    run.settle()
    words =[v.get("word") for v in run.state().get("vocab", [])]
    if MARK_WORD not in words:
        raise AssertionError("từ mới chưa vào /api/state")
    return f"thêm từ {MARK_WORD!r}; sổ có {len(words)} từ"


def flow_note(run: Run) -> str:
    run.go("#/notes", 400)
    run.page.locator("#app-main button", has_text="Ghi chú mới").first.click()
    run.page.wait_for_timeout(300)
    run.page.fill('#app-main input[name="title"]', MARK_NOTE)
    run.page.fill('#app-main textarea[name="body"]', "Nội dung **kiểm thử** sau khi cài đặt.")
    run.page.locator('#app-main button[type="submit"]', has_text="Lưu").first.click()
    run.page.wait_for_timeout(400)
    run.settle()
    if MARK_NOTE not in json.dumps(run.state().get("notes", []), ensure_ascii=False):
        raise AssertionError("ghi chú chưa vào /api/state")
    return "tạo ghi chú Markdown"


def flow_exam(run: Run) -> str:
    ex = find_exercise(run.state(), lambda e: e.get("kind") == "mock" or bool(e.get("exam")))
    if not ex:
        raise AssertionError("không thấy đề thi thử mẫu")
    run.go(f"#/exam/{ex['id']}", 500)
    run.page.locator("#app-main button", has_text=re.compile("Vào phòng thi|Tiếp tục")).first.click()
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


def flow_dictation(run: Run) -> str:
    st = run.state()
    local = [d for d in st.get("dictations", []) if not (d.get("media") or {}).get("videoId") and not d.get("youtubeId")]
    if not local:
        raise AssertionError("không thấy bài chép chính tả có tệp nghe")
    run.go(f"#/dictation/{local[0]['id']}", 500)
    run.page.locator('#app-main button[type="submit"]', has_text="Bắt đầu").first.click()
    run.page.wait_for_timeout(400)
    run.page.locator("#app-main textarea").first.fill("we still need to check the venue")
    run.page.locator('#app-main button[data-action="check"]').first.click()
    run.page.wait_for_timeout(400)
    run.settle(800)
    return "nghe, gõ, kiểm tra câu 1"


def sw_status(run: Run) -> dict:
    return run.page.evaluate("() => fetch('/api/sw-status', { credentials: 'same-origin' }).then((r) => r.json())")


def flow_sw(run: Run, engine: bool) -> str:
    if not engine:
        run.go("#/sw", 500)
        st = sw_status(run)
        if st.get("state") not in ("missing", "stopped", "error", "starting", "ready"):
            raise AssertionError(f"trạng thái lạ: {st}")
        return f"trang #/sw mở được, bộ máy: {st.get('state')}"
    deadline = time.time() + 240
    st: dict = {}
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
    for r in ("#/sw", "#/sw?tab=attempts"):
        run.go(r, 900)
    return f"bộ máy {st.get('version') or ''} sẵn sàng; /api/sw/sessions {code}"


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
    if MARK_NOTE not in run.text():
        raise AssertionError("trang Ghi chú không hiện ghi chú đã tạo")
    return f"còn tên, ghi chú, từ mới, {len(done)} bài đã làm"


def main() -> int:
    ap = argparse.ArgumentParser(description="Kiểm thử tính năng Nhịp qua trình duyệt (dùng cho kiểm thử cài đặt)")
    ap.add_argument("--url", required=True)
    ap.add_argument("--giai-doan", default="dau", choices=["dau", "sau-khoi-dong-lai"])
    ap.add_argument("--noi-viet", action="store_true", help="bộ máy Nói & Viết đã cài: chờ sẵn sàng và kiểm #/sw")
    ap.add_argument("--chi-noi-viet", action="store_true", help="chỉ kiểm Nói & Viết (sau khi vừa cài bộ máy)")
    ap.add_argument("--json", default="", help="ghi kết quả đầy đủ ra tệp JSON")
    args = ap.parse_args()

    from playwright.sync_api import sync_playwright

    base = args.url.rstrip("/")
    tmp = Path(args.json).resolve().parent if args.json else Path.cwd()
    tmp.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    channel = ""
    steps: list[dict] = []
    pages = 0
    with sync_playwright() as p:
        browser, channel = launch_browser(p)
        try:
            ctx = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
            page = ctx.new_page()
            run = Run(page, base, tmp / "anh-truot")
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
                run.step("xuat-sao-luu", lambda: flow_export(run, tmp))
                run.step("lam-bai-part5", lambda: flow_quiz(run))
                run.step("so-loi-sai-on-xoay", lambda: flow_mistakes(run))
                run.step("on-the", lambda: flow_review(run))
                run.step("them-tu", lambda: flow_add_word(run))
                run.step("ghi-chu", lambda: flow_note(run))
                run.step("thi-thu", lambda: flow_exam(run))
                run.step("chep-chinh-ta", lambda: flow_dictation(run))
                run.step("noi-viet", lambda: flow_sw(run, args.noi_viet))
                run.step("tai-lai-trang", lambda: flow_reload(run))
            run.settle(600)
            steps = run.steps
            ctx.close()
        finally:
            browser.close()
    ok = bool(steps) and all(s["ok"] for s in steps)
    summary = {"ok": ok, "giai_doan": "noi-viet" if args.chi_noi_viet else args.giai_doan, "trinh_duyet": channel,
               "so_trang": pages, "giay": round(time.perf_counter() - t0, 1), "buoc": steps}
    if args.json:
        Path(args.json).write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
