"""Kiểm giao diện mở đầu, ghi chép, chép chính tả bằng Playwright (server tạm trong .tmp/); in 1 dòng JSON.
Dùng: engine/.venv/bin/python tools/mo-dau-e2e.py [--port 5411] [--shots dir] [--chi tên]."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "tests"))
from e2e_chung import CO_TRINH_DUYET, moi_truong_rieng  # noqa: E402
from e2e_chung import E2E_DESKTOP_VIEWPORTS  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parent))


def wait_server(base: str, timeout: float = 20.0) -> None:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(base + "/", timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("máy chủ không phản hồi")


def launch(p):
    exe = os.environ.get("NHIP_E2E_CHROMIUM", "")
    kw = {"headless": True, "args": [*CO_TRINH_DUYET, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"]}
    if exe and Path(exe).exists():
        kw["executable_path"] = exe
    return p.chromium.launch(**kw)


SIZES = list(E2E_DESKTOP_VIEWPORTS)


def new_page(browser, w, h, theme="light", base=None):
    ctx = browser.new_context(viewport={"width": w, "height": h}, color_scheme=theme, permissions=["microphone"])
    page = ctx.new_page()
    errs: list[str] = []
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.on("console", lambda m: errs.append(f"console: {m.text}") if m.type == "error" else None)
    page.errs = errs  # type: ignore[attr-defined]
    return ctx, page


def goto(page, base, route):
    page.goto(f"{base}/index.html#{route}")
    page.wait_for_selector("#view, main", timeout=10000)
    page.wait_for_timeout(500)


CHECKS: dict = {}


def check(name):
    def deco(fn):
        CHECKS[name] = fn
        return fn
    return deco


@check("lan-dau-1")
def lan_dau_1(browser, base, shots, theme):
    """Dữ liệu trống trên các khung PC: nút học đầu và liên kết tài liệu nằm trong màn đầu, không tràn ngang."""
    out = []
    for label, w, h in SIZES:
        ctx, page = new_page(browser, w, h, theme)
        goto(page, base, "/")
        r = page.evaluate("""() => {
          const b = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return Math.round(r.bottom); };
          return { start: b(".welcome a[href='#/bat-dau']"), sample: b("[data-action=load-sample]"), docs: b(".welcome a[href='#/tai-len']"),
                   overflow: document.documentElement.scrollWidth > innerWidth, h: innerHeight };
        }""")
        out.append((label, r))
        if shots:
            page.screenshot(path=str(shots / f"lan-dau-1-{label}-{theme}.png"))
        assert r["start"] and r["start"] < h, f"{label}: nút Bắt đầu ngoài màn đầu {r}"
        assert r["docs"] and r["docs"] < h, f"{label}: liên kết tài liệu ngoài màn đầu {r}"
        assert not r["overflow"], f"{label}: tràn ngang"
        steps = page.evaluate("() => { const e = document.querySelector('.welcome__steps'); return e && getComputedStyle(e).display !== 'none'; }")
        assert steps, f"{label}: .welcome__steps phải hiện trên PC"
        ctx.close()
    # file://: chỉ thêm một dòng nhỏ, không có khối callout thứ hai
    ctx, page = new_page(browser, 1366, 768, theme)
    page.goto((ROOT / "index.html").as_uri() + "#/")
    page.wait_for_selector(".welcome", timeout=10000)
    page.wait_for_timeout(500)
    r = page.evaluate("() => ({ full: !!document.querySelector('[data-action=load-sample]'), callout: !!document.querySelector('.welcome .callout'), note: [...document.querySelectorAll('.welcome p.xs')].some(p => /Sổ này nằm riêng/.test(p.textContent)) })")
    if shots:
        page.screenshot(path=str(shots / f"lan-dau-1-file-1366-{theme}.png"), full_page=True)
    # Có nội dung lớp (content/sessions đã build) thì lời chào gọn, không có dòng này: chỉ kiểm khi là lời chào đầy đủ
    assert not r["callout"] and (r["note"] or not r["full"]), f"file://: {r}"
    ctx.close()
    return out


SCAN_JS = """() => {
  const bad = [];
  const seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walk.nextNode())) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || seen.has(el) || el.closest('kbd, script, style, noscript, [hidden], .sr-only')) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
    const px = parseFloat(cs.fontSize);
    if (px < 11.99) bad.push(`${px}px ${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').split(' ')[0]} "${n.nodeValue.trim().slice(0, 24)}"`);
  }
  return bad;
}"""


@check("lan-dau-3")
def lan_dau_3(browser, base, shots, theme):
    """Mọi chữ đọc được trên '/', '/progress', '/notes', '/dictation', '/practice' phải >= 12 px (trừ kbd); tabbar và tuần không tràn."""
    for label, w, h in SIZES:
        ctx, page = new_page(browser, w, h, theme)
        goto(page, base, "/")
        if page.query_selector("[data-action=load-sample]"):  # máy chủ tạm dùng chung: dữ liệu mẫu có thể đã nạp
            page.click("[data-action=load-sample]")
            page.wait_for_timeout(1200)
        for route in ["/", "/progress", "/notes", "/dictation", "/practice"]:
            goto(page, base, route)
            bad = page.evaluate(SCAN_JS)
            if shots:
                page.screenshot(path=str(shots / f"lan-dau-3-{route.strip('/') or 'home'}-{label}-{theme}.png"))
            assert not bad, f"{label} {route}: {bad[:8]}"
            ov = page.evaluate("() => document.documentElement.scrollWidth > innerWidth")
            assert not ov, f"{label} {route}: tràn ngang"
        ctx.close()
    # 1. Thanh điều hướng trên #main-nav ở 1024x768 và 1366x768: mọi mục hiện đủ, không cắt chữ hay tràn khung
    for label, w, h in (("1024x768", 1024, 768), ("1366x768", 1366, 768)):
        ctx, page = new_page(browser, w, h, theme)
        goto(page, base, "/")
        nav_bad = page.evaluate("""() => {
          const nav = document.querySelector('#main-nav');
          if (!nav || nav.offsetParent === null) return ['không thấy #main-nav'];
          const items = [...nav.querySelectorAll('a, button')].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          if (!items.length) return ['không có mục trong #main-nav'];
          return items
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.right > innerWidth + 1 || r.left < -1 || e.scrollWidth > e.clientWidth + 2;
            })
            .map((e) => (e.textContent || '').trim());
        }""")
        assert not nav_bad, f"{label}: #main-nav bị cắt hoặc tràn {nav_bad}"
        ctx.close()
    # 2. Cửa sổ PC Zoom 200% (683x384): thanh dưới .tabbar hiện khi bề rộng <= 860 px và không cắt nhãn
    ctx, page = new_page(browser, 683, 384, theme)
    goto(page, base, "/")
    assert page.evaluate("() => document.querySelectorAll('.tabbar a, .tabbar button').length") >= 5, "không thấy thanh dưới ở Zoom 200%"
    cut = page.evaluate("() => [...document.querySelectorAll('.tabbar a, .tabbar button')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim())")
    assert not cut, f"683x384 (Zoom 200%): nhãn thanh dưới bị cắt {cut}"
    ctx.close()


@check("ghi-chep")
def ghi_chep(browser, base, shots, theme):
    """Ghi chép trống: không tab, không bộ lọc, hai nút trong khung; form mới có nhãn Chủ đề, Thẻ; không tràn ngang."""
    for label, w, h in SIZES:
        ctx, page = new_page(browser, w, h, theme)
        goto(page, base, "/notes")
        r = page.evaluate("""() => ({ tabs: !!document.querySelector('.notes-tabs'), filter: !!document.querySelector('.notes-filter-bar'),
          btns: document.querySelectorAll('.empty [data-new]').length, ov: document.documentElement.scrollWidth > innerWidth })""")
        if shots:
            page.screenshot(path=str(shots / f"ghi-chep-trong-{label}-{theme}.png"))
        assert not r["tabs"] and not r["filter"] and r["btns"] == 2 and not r["ov"], f"{label}: {r}"
        goto(page, base, "/notes?new=note")
        page.fill("input[name=topic]", "Giới từ")
        page.fill("input[name=tags]", "lỗi hay gặp, từ mới")
        vis = page.evaluate("() => [...document.querySelectorAll('.note-props__lbl')].map(e => e.getBoundingClientRect().width > 0 && !e.classList.contains('sr-only')).every(Boolean) && document.querySelectorAll('.note-props__lbl').length === 2")
        ov = page.evaluate("() => document.documentElement.scrollWidth > innerWidth")
        if shots:
            page.screenshot(path=str(shots / f"ghi-chep-moi-{label}-{theme}.png"))
        assert vis and not ov, f"{label}: nhãn thuộc tính vis={vis} tràn={ov}"
        ctx.close()


def open_first_dictation(page, base):
    """Mở bài chép mẫu (content/examples chép vào content/sessions rồi build); trả về id."""
    goto(page, base, "/dictation")
    page.wait_for_function("() => window.TA && TA.store.get().dictations && TA.store.get().dictations.length > 0", timeout=10000)
    rid = page.evaluate("() => TA.store.get().dictations[0].id")
    goto(page, base, f"/dictation/{rid}")
    return rid


@check("chep-2")
def chep_2(browser, base, shots, theme):
    """Đọc theo câu này: chỉ sau khi chấm; ghi âm bằng mic giả không tự dừng khi vẽ lại; bản ghi có dữ liệu."""
    for label, w, h in SIZES:
        ctx, page = new_page(browser, w, h, theme)
        open_first_dictation(page, base)
        page.click("[data-start] button[type=submit], [data-start] [data-which]")
        page.wait_for_selector("[data-typed]", timeout=10000)
        assert not page.query_selector("[data-action=shadow-one]"), "chưa chấm mà đã có nút Đọc theo câu này"
        page.fill("[data-typed]", "is the venue ready")
        page.click("[data-action=check]")
        page.wait_for_selector("[data-action=shadow-one]", timeout=5000)
        assert not page.query_selector("[data-shadow-rec]"), "khung ghi âm hiện trước khi bấm"
        page.click("[data-action=shadow-one]")
        page.click("[data-shadow-rec]")
        page.wait_for_selector("[data-shadow-rec][aria-pressed=true]", timeout=5000)
        page.wait_for_timeout(1200)  # nếu vẽ lại tắt mic thì nút đã về Ghi âm
        still = page.evaluate("() => document.querySelector('[data-shadow-rec]').getAttribute('aria-pressed')")
        assert still == "true", "vẽ lại đã tắt mic"
        if shots:
            page.screenshot(path=str(shots / f"chep-2-ghi-{label}-{theme}.png"))
        page.click("[data-shadow-rec]")
        page.wait_for_selector("[data-shadow-listen]", timeout=5000)
        size = page.evaluate("async () => { const u = [...document.querySelectorAll('[data-shadow-listen]')]; return u.length; }")
        assert size == 1
        if shots:
            page.screenshot(path=str(shots / f"chep-2-xong-{label}-{theme}.png"))
        ctx.close()


@check("chep-3")
def chep_3(browser, base, shots, theme):
    """Trang chép chính tả trống: hai nút trong khung; trang chủ có dòng mời thử khi có buổi nghe mà chưa có bài chép."""
    for label, w, h in SIZES:
        ctx, page = new_page(browser, w, h, theme)
        goto(page, base, "/dictation")
        page.wait_for_function("() => window.TA && TA.store.get().sessions.length > 0", timeout=10000)
        page.evaluate("() => TA.store.update((s) => { s.dictations = []; })")
        goto(page, base, "/dictation")
        page.wait_for_selector(".empty", timeout=5000)
        n = page.evaluate("() => document.querySelectorAll('.empty a.btn').length")
        ov = page.evaluate("() => document.documentElement.scrollWidth > innerWidth")
        if shots:
            page.screenshot(path=str(shots / f"chep-3-trong-{label}-{theme}.png"))
        assert n == 2 and not ov, f"{label}: nút trong khung={n} tràn={ov}"
        goto(page, base, "/")
        has = page.evaluate("() => /Thử chép chính tả/.test(document.body.textContent)")
        if shots:
            page.screenshot(path=str(shots / f"chep-3-home-{label}-{theme}.png"), full_page=True)
        assert has, f"{label}: trang chủ không có dòng mời thử chép chính tả"
        ctx.close()


@check("chep-4")
def chep_4(browser, base, shots, theme):
    """#/dictation/new: không còn tên thư mục du-lieu; chọn một tệp âm thanh thì nút Tiếp không bị thanh dưới che."""
    import wave
    wav = Path(tempfile.mkdtemp(prefix="mo-dau-wav-", dir=str(ROOT / ".tmp"))) / "mau.wav"
    with wave.open(str(wav), "wb") as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000); f.writeframes(b"\x00\x00" * 8000)
    try:
        for label, w, h in SIZES:
            ctx, page = new_page(browser, w, h, theme)
            goto(page, base, "/dictation/new")
            page.wait_for_selector("[data-drop=media]", timeout=5000)
            txt = page.evaluate("() => document.body.textContent")
            assert "du-lieu" not in txt, f"{label}: còn tên thư mục du-lieu"
            page.set_input_files("[data-media-input]", str(wav))
            page.wait_for_timeout(800)
            if shots:
                page.screenshot(path=str(shots / f"chep-4-{label}-{theme}.png"), full_page=True)
            page.evaluate("() => window.scrollTo(0, document.documentElement.scrollHeight)")
            page.wait_for_timeout(200)
            r = page.evaluate("""() => {
              const next = [...document.querySelectorAll('.dict-new button.btn--primary, .dict-new .btn--primary')].pop();
              const tb = document.querySelector('.tabbar');
              if (!next) return null;
              const nb = next.getBoundingClientRect().bottom;
              const tt = tb && getComputedStyle(tb).display !== 'none' ? tb.getBoundingClientRect().top : innerHeight;
              return { nb: Math.round(nb), tt: Math.round(tt), ov: document.documentElement.scrollWidth > innerWidth };
            }""")
            assert r and r["nb"] <= r["tt"] and not r["ov"], f"{label}: {r}"
            ctx.close()
    finally:
        shutil.rmtree(wav.parent, ignore_errors=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=5411)
    ap.add_argument("--shots", default="")
    ap.add_argument("--chi", default="")
    ap.add_argument("--theme", default="light,dark")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright

    shots = Path(a.shots) if a.shots else None
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    data = Path(tempfile.mkdtemp(prefix="mo-dau-", dir=str(ROOT / ".tmp")))
    srv = subprocess.Popen(["node", str(ROOT / "tools" / "server.mjs"), "--port", str(a.port), "--data", str(data)],
                           cwd=str(ROOT), env=moi_truong_rieng(data), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{a.port}"
    results, ok = {}, True
    try:
        wait_server(base)
        with sync_playwright() as p:
            browser = launch(p)
            # lan-dau-3 nạp dữ liệu mẫu vào máy chủ tạm dùng chung, nên chạy sau các mục cần dữ liệu trống
            for name, fn in sorted(CHECKS.items(), key=lambda kv: kv[0] == 'lan-dau-3'):
                if a.chi and a.chi != name:
                    continue
                try:
                    for theme in a.theme.split(","):
                        fn(browser, base, shots, theme)
                    results[name] = "đạt"
                except Exception as exc:  # noqa: BLE001
                    ok = False
                    results[name] = f"trượt: {' '.join(str(exc).split())[:600]}"
            browser.close()
    finally:
        srv.terminate()
        try:
            srv.wait(10)
        except Exception:
            srv.kill()
        shutil.rmtree(data, ignore_errors=True)
    print(json.dumps(results, ensure_ascii=False, indent=1))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
