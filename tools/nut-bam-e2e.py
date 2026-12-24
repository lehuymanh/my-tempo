"""Bấm MỌI nút, liên kết, ô nhập của các màn hình đã khai trong một tệp JSON và ghi lại nút nào chết, nút nào gây lỗi.

  engine/.venv/Scripts/python.exe tools/nut-bam-e2e.py --man-hinh <tệp.json> --ra .tmp/nut-bam
      [--goi <thư mục Nhịp>] [--du-lieu <thư mục dữ liệu mẫu>] [--rong 1366x768] [--nen light|dark]
      [--mang co|mat-internet] [--tho 4] [--cap 1] [--chi <mã,mã>]
  engine/.venv/Scripts/python.exe tools/nut-bam-e2e.py --tu-kiem

Mỗi màn hình: { "ma", "mang", "dia_chi", "buoc": [mã JavaScript chạy trước khi quét], "cap": 3 }. Mỗi lần bấm mở một phiên trình duyệt mới
trên dữ liệu sạch (chép từ --du-lieu; không có thì trống), nên nút trước không làm bẩn nút sau. Phần hiện ra sau khi bấm (hộp thoại, menu,
bước kế trên cùng địa chỉ) được quét tiếp tới "cap" tầng. Không bấm: nút gọi YouTube, cài công cụ, chấm bằng Claude (KHONG_BAM), liên kết ra ngoài.

"Có phản hồi" là khi có ít nhất một thay đổi KHÔNG tự xảy ra lúc đứng yên: trang, địa chỉ, tiêu điểm, yêu cầu mạng, âm thanh, chép, tải tệp, hộp chọn tệp.
Ghi <ra>/nut.json (mỗi nút một bản ghi) và <ra>/anh/. Không nằm trong npm run check. Trình duyệt: biến NHIP_E2E_CHROMIUM như tools/ui-smoke.py.
"""

from __future__ import annotations

import argparse
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Empty, Queue

ROOT = Path(__file__).resolve().parent.parent

# Nút không bấm trong lượt quét chung: (mẫu khớp trên khoá của nút, lý do)
KHONG_BAM = [
    (r"data-yt-(sub-install|use|use-manual|sub-refetch|track)\b|data-sw-yt|sw-youtube|yt-dlp|youtube", "gọi YouTube hoặc cài trình tải"),
    (r"data-sw-(cc-start|api-run|grade-auto|connect-desktop|open-folder)\b|setup-ai", "chấm bằng Claude hoặc đổi cấu hình máy; có lượt riêng"),
    (r"shutdown|Tắt Nhịp", "tắt máy chủ"),
]
GIONG_NHAU = 4  # số nút cùng khuôn (thẻ trong danh sách dài) được bấm trên mỗi màn hình

THEO_DOI = r"""
(() => {
  if (window.__nb) return;
  const nb = window.__nb = { nen: new WeakSet(), dem: 0, viec: [], dangDo: 'cho' };
  const ghi = (v) => { if (nb.dangDo === 'bam') nb.viec.push(v); };
  const boc = (o, ten, nhan) => {
    if (!o || typeof o[ten] !== 'function') return;
    const goc = o[ten];
    o[ten] = function (...a) { ghi(nhan); return goc.apply(this, a); };
  };
  boc(window.HTMLMediaElement && HTMLMediaElement.prototype, 'play', 'am-thanh');
  boc(window.HTMLMediaElement && HTMLMediaElement.prototype, 'pause', 'am-thanh');
  boc(window.AudioScheduledSourceNode && AudioScheduledSourceNode.prototype, 'start', 'am-thanh');
  boc(window.speechSynthesis && Object.getPrototypeOf(speechSynthesis), 'speak', 'am-thanh');
  boc(window.Clipboard && Clipboard.prototype, 'writeText', 'chep');
  boc(window.Clipboard && Clipboard.prototype, 'readText', 'chep');
  boc(Document.prototype, 'execCommand', 'chep');
  boc(window, 'open', 'mo-cua-so');
  boc(window, 'print', 'in');
  boc(window.MediaDevices && MediaDevices.prototype, 'getUserMedia', 'micro');
  const batDau = () => {
    new MutationObserver((ds) => {
      for (const d of ds) {
        const n = d.target.nodeType === 1 ? d.target : d.target.parentElement;
        if (!n) continue;
        if (nb.dangDo === 'nen') { nb.nen.add(n); continue; }
        if (nb.dangDo !== 'bam') continue;
        if (d.type === 'attributes' && d.target === nb.nut && /^(data-)?(focus|hover|pressing)|^style$/.test(d.attributeName || '')) continue;
        let p = n, quen = false;
        while (p) { if (nb.nen.has(p)) { quen = true; break; } p = p.parentElement; }
        if (!quen) nb.dem++;
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    let hen = 0;
    addEventListener('scroll', () => { if (nb.dangDo === 'bam' && Math.abs(scrollY - nb.cuon) > 20 && !hen) { hen = 1; ghi('cuon'); } }, { capture: true, passive: true });
  };
  if (document.documentElement) batDau(); else addEventListener('DOMContentLoaded', batDau);

  const CHON = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=switch], [role=option], [contenteditable=true]';
  const chu = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const hien = (e) => {
    if (!e.getClientRects().length) return false;
    if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true, opacityProperty: false })) return false;
    return !e.closest('[inert], [aria-hidden=true]');
  };
  const tenDoc = (e) => {
    const by = e.getAttribute('aria-labelledby');
    if (by) { const t = chu(by.split(/\s+/).map((i) => (document.getElementById(i) || {}).textContent).join(' ')); if (t) return t; }
    const nh = e.labels && e.labels.length ? chu([...e.labels].map((l) => l.textContent).join(' ')) : '';
    const alt = chu([...e.querySelectorAll ? e.querySelectorAll('img[alt], svg[aria-label], svg title') : []].map((i) => i.getAttribute('alt') || i.getAttribute('aria-label') || i.textContent).join(' '));
    return chu(e.getAttribute('aria-label')) || nh || chu(e.innerText || e.textContent) || alt || chu(e.title) || chu(e.placeholder);
  };
  const lapLai = (e) => {
    const c = e.closest('li, tr, article, [role=option], [role=row]');
    return !!(c && c.parentElement && [...c.parentElement.children].filter((x) => x.tagName === c.tagName && x.className === c.className).length >= 4);
  };
  nb.quet = () => {
    const thay = {}, ra = [];
    // Hộp thoại đang mở chặn phần còn lại của trang: chỉ quét bên trong nó
    const hop = [...document.querySelectorAll('dialog[open], [aria-modal=true]')].filter(hien).pop() || null;
    for (const e of document.querySelectorAll(CHON)) {
      if (!hien(e) || (hop && !hop.contains(e))) continue;
      const dl = [...e.attributes].filter((a) => a.name.startsWith('data-')).map((a) => (a.value && a.value.length < 24 ? `${a.name}=${a.value}` : a.name)).sort().join(',');
      const ten = tenDoc(e).slice(0, 80);
      const goc = [e.tagName.toLowerCase(), e.type && e.tagName !== 'A' ? e.type : '', e.getAttribute('role') || '', dl, e.tagName === 'A' ? e.getAttribute('href') : '', e.name || '', ten].join('|');
      const thu = thay[goc] = (thay[goc] ?? -1) + 1;
      const lop = [...e.classList].filter((c) => !/^(is|has)-/.test(c)).join('.');
      const dlt = [...e.attributes].filter((a) => a.name.startsWith('data-')).map((a) => (/^[a-z][a-z-]{1,24}$/.test(a.value) ? `${a.name}=${a.value}` : a.name)).sort().join(',');
      const khuon = [e.tagName, lop, dlt, lapLai(e) ? '*' : ten.replace(/\d+/g, '#')].join('|');
      const r = e.getBoundingClientRect();
      const bam = e.labels && e.labels.length && /checkbox|radio/.test(e.type) ? e.labels[0].getBoundingClientRect() : r;
      ra.push({
        khoa: goc + '#' + thu, khuon, the: e.tagName.toLowerCase(), loai: e.type || '', ten, href: e.tagName !== 'A' ? '' : e.origin === location.origin ? e.pathname + e.search + e.hash : e.href,
        mot_muc: e.tagName === 'SELECT' && [...e.options].filter((o) => !o.disabled).length < 2,
        chi_doc: !!e.readOnly,
        tat: !!(e.disabled || e.getAttribute('aria-disabled') === 'true' || e.closest('fieldset[disabled]')),
        chon_san: e.checked === true && e.type === 'radio' || ['aria-selected', 'aria-pressed', 'aria-current', 'aria-checked'].some((a) => e.getAttribute(a) && e.getAttribute(a) !== 'false'),
        rong: Math.round(Math.max(r.width, bam.width)), cao: Math.round(Math.max(r.height, bam.height)),
        trong_dong: e.tagName === 'A' && getComputedStyle(e).display === 'inline',
        vo: !(document.querySelector('#app-main') || document.body).contains(e) && !hop,
      });
      nb.kho = nb.kho || new Map(); nb.kho.set(goc + '#' + thu, e);
    }
    return ra;
  };
  nb.lay = (k) => { nb.kho = new Map(); nb.quet(); return nb.kho.get(k) || null; };
  nb.truoc = (e) => { nb.nut = e; nb.dem = 0; nb.viec = []; nb.cuon = scrollY; nb.dia = location.href; nb.tieu = document.activeElement; nb.gt = [e.value, e.checked, e.open]; nb.dangDo = 'bam'; };
  nb.sau = () => {
    const e = nb.nut, a = document.activeElement, main = document.querySelector('#app-main') || document.body;
    const v = [...new Set(nb.viec)];
    if (nb.dem) v.push('trang');
    if (location.href !== nb.dia) v.push('dia-chi');
    if (a && a !== nb.tieu && a !== e && a !== document.body) v.push('tieu-diem');
    if (e.isConnected && (e.value !== nb.gt[0] || e.checked !== nb.gt[1] || e.open !== nb.gt[2])) v.push('gia-tri');
    const g = document.documentElement;
    return { viec: v, mat_tieu_diem: !e.isConnected && a === document.body, trang_trang: (main.innerText || '').trim().length < 15 && !main.querySelector('img, video, canvas, svg'), tran: g.scrollWidth > innerWidth + 1 ? g.scrollWidth - innerWidth : 0, dia: location.href };
  };
})();
"""


def cong_trong() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def mo_trinh_duyet(p):
    exe = os.environ.get("NHIP_E2E_CHROMIUM", "")
    co = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
    thu = ([{"executable_path": exe}] if exe and Path(exe).exists() else []) + [{"channel": "msedge"}, {"channel": "chrome"}, {}]
    loi = None
    for kw in thu:
        try:
            return p.chromium.launch(headless=True, args=co, **kw)
        except Exception as e:  # thử trình duyệt kế tiếp
            loi = e
    raise RuntimeError(f"không khởi động được trình duyệt: {loi}")


class May:
    """Một máy chủ Nhịp riêng của một luồng, dữ liệu chép từ thư mục mẫu; lam_sach() đưa dữ liệu về như đầu."""

    def __init__(self, goi: Path, mau: Path | None, noi: Path, mat_internet: bool):
        self.goi, self.mau, self.noi, self.mat = goi, mau, noi, mat_internet
        self.tien, self.cong, self.goc = None, 0, None
        self.bat()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.cong}"

    def bat(self) -> None:
        shutil.rmtree(self.noi, ignore_errors=True)
        if self.mau:
            shutil.copytree(self.mau, self.noi)
        else:
            self.noi.mkdir(parents=True)
        self.cong = cong_trong()
        env = dict(os.environ)
        if self.mat:
            for k in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY"):
                env[k] = "http://127.0.0.1:9"
            env["NO_PROXY"] = env["no_proxy"] = "127.0.0.1,localhost"
        self.tien = subprocess.Popen(["node", "tools/server.mjs", "--port", str(self.cong), "--data", str(self.noi)], cwd=self.goi, env=env, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        han = time.time() + 20
        while time.time() < han:
            try:
                with urllib.request.urlopen(f"{self.url}/", timeout=2) as r:
                    self.cookie = (r.headers.get("Set-Cookie") or "").split(";")[0]
                    break
            except Exception:
                time.sleep(0.15)
        else:
            raise RuntimeError(f"máy chủ không mở ở {self.url}")
        han = time.time() + 60
        while time.time() < han and self.goi_api("/api/sw-status")[0].get("state") == "starting":
            time.sleep(0.5)
        self.goc, self.rev = self.goi_api("/api/state")

    def goi_api(self, duong: str, than: dict | None = None):
        d = json.dumps(than).encode() if than is not None else None
        q = urllib.request.Request(self.url + duong, data=d, method="POST" if d else "GET", headers={"Cookie": self.cookie, "X-Nhip": "1", "Content-Type": "application/json", "Origin": self.url})
        with urllib.request.urlopen(q, timeout=30) as r:
            return json.loads(r.read() or b"{}"), r.headers.get("X-Rev")

    def dem(self) -> dict:
        s = self.goi_api("/api/state")[0]
        return {k: len(v) for k, v in s.items() if isinstance(v, list)}

    def lam_sach(self, ban_bo_may: bool) -> None:
        rev = self.goi_api("/api/state")[1]
        if ban_bo_may or (rev != self.rev and self.goc.get("empty")):
            self.tat()
            self.bat()
        elif rev != self.rev:
            self.goi_api("/api/import", {"client": "nut-bam", "data": self.goc})
            self.rev = self.goi_api("/api/state")[1]

    def tat(self) -> None:
        if self.tien:
            self.tien.stdin.close()
            self.tien.terminate()
            try:
                self.tien.wait(8)
            except subprocess.TimeoutExpired:
                self.tien.kill()
            self.tien = None


class ThoBam:
    def __init__(self, browser, may, a, ra: Path):
        self.b, self.may, self.a, self.ra = browser, may, a, ra
        self.rong, self.cao = (int(x) for x in a.rong.split("x"))

    def mo(self, man: dict, duong: list[str]):
        """Phiên mới, mở màn hình, chạy các bước, bấm lần lượt các nút dẫn tới tầng đang quét."""
        ctx = self.b.new_context(viewport={"width": self.rong, "height": self.cao}, permissions=["microphone", "clipboard-read", "clipboard-write"] if self.may else [], accept_downloads=True)
        ctx.add_init_script(THEO_DOI)
        goc = self.may.url if self.may else man["goc"]
        if self.a.mang == "mat-internet":
            ctx.route(lambda u: not u.startswith((goc, "data:", "blob:")), lambda r: r.abort())
        pg = ctx.new_page()
        pg.set_default_timeout(4000)
        pg.nk = []
        pg.on("console", lambda m: m.type == "error" and pg.nk.append(("loi", f"console: {m.text[:300]}")))
        pg.on("pageerror", lambda e: pg.nk.append(("loi", f"lỗi trang: {str(e)[:300]}")))
        pg.on("response", lambda r: r.url.startswith(goc) and r.status >= 400 and pg.nk.append(("loi", f"HTTP {r.status} {r.request.method} {r.url[len(goc):][:120]}")))
        pg.on("request", lambda r: "/api/events" not in r.url and pg.nk.append(("mang", f"{r.method} {r.url[len(goc):] if r.url.startswith(goc) else r.url}"[:160])))
        pg.on("dialog", lambda d: (pg.nk.append(("viec", "hop-thoai")), d.accept()))
        pg.on("download", lambda d: pg.nk.append(("viec", "tai-tep")))
        pg.on("filechooser", lambda f: pg.nk.append(("viec", "chon-tep")))
        pg.goto(goc + "/" + man["dia_chi"], wait_until="load")
        if self.may:
            pg.wait_for_function("() => window.TA && TA.store && (document.querySelector('#app-main') || {}).childElementCount > 0", timeout=15000)
            if self.a.nen == "dark":  # nền theo cài đặt trong dữ liệu; đặt tại trang để không làm đổi dữ liệu mẫu
                pg.evaluate("() => TA.theme.apply('dark')")
        pg.wait_for_timeout(250)
        for b in man.get("buoc", []):
            pg.evaluate(b)
            pg.wait_for_timeout(450)
        for k in duong:
            for _ in range(12):
                h = pg.evaluate_handle("(k) => window.__nb.lay(k)", k).as_element()
                if h:
                    break
                pg.wait_for_timeout(300)
            if not h:
                raise LookupError(f"không thấy lại nút của tầng trước: {k[:90]}")
            self.thao_tac(pg, h)
            pg.wait_for_timeout(600)
        return ctx, pg

    @staticmethod
    def thao_tac(pg, h, kep: bool = False) -> None:
        the, loai = h.evaluate("(e) => [e.tagName.toLowerCase(), e.type || '']")
        if the == "select":
            h.evaluate("(e) => { e.focus(); const o = [...e.options].find((x) => !x.selected && !x.disabled); if (o) { e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } }")
        elif the == "textarea" or h.evaluate("(e) => e.isContentEditable") or (the == "input" and loai not in ("checkbox", "radio", "button", "submit", "file", "range", "color")):
            h.fill({"number": "3", "date": "2026-12-24", "time": "08:00", "url": "https://example.com", "email": "a@example.com"}.get(loai, "kiểm thử meeting"))
        elif loai == "range":
            h.focus()
            pg.keyboard.press("ArrowRight")
        elif the == "input" and loai in ("checkbox", "radio"):
            h.evaluate("(e) => (e.labels && e.labels[0] || e).scrollIntoView({ block: 'center' })")
            h.evaluate_handle("(e) => e.labels && e.labels[0] || e").as_element().click(timeout=2500)  # ô thật thường nằm dưới nhãn
        elif h.evaluate("(e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).position !== 'static' && r.bottom <= 0; }"):
            h.focus()  # liên kết "Bỏ qua đến nội dung chính": chỉ hiện khi có tiêu điểm bàn phím
            pg.keyboard.press("Enter")
        else:
            (h.dblclick if kep else h.click)(timeout=2500)

    def bam(self, man: dict, duong: list[str], nut: dict, kep: bool = False) -> dict:
        ctx, pg = self.mo(man, duong)
        ban_bo_may = False
        try:
            for _ in range(12):  # trang nạp dữ liệu sau khi vẽ khung (Nói & Viết): chờ nút hiện ra
                h = pg.evaluate_handle("(k) => window.__nb.lay(k)", nut["khoa"]).as_element()
                if h:
                    break
                pg.wait_for_timeout(300)
            if not h:
                return {"ket_qua": "loi", "bang_chung": ["nút không còn khi mở lại màn hình"], "moi": []}
            cu = {n["khoa"] for n in pg.evaluate("() => window.__nb.quet()")}
            pg.evaluate("() => { window.__nb.dangDo = 'nen'; }")
            pg.wait_for_timeout(350 if self.may else 700)
            moc = len(pg.nk)
            dia0 = pg.url
            h.evaluate("(e) => window.__nb.truoc(e)")
            try:
                self.thao_tac(pg, h, kep)
            except Exception as e:
                s = str(e)
                ly = "bị phần khác che, không bấm được" if "intercepts pointer" in s else s.split("\n")[0][:200]
                che = re.search(r"<[^>]{0,160}>[^\n]{0,40} intercepts", s)
                return {"ket_qua": "loi", "bang_chung": [ly + (f": {che.group(0)[:160]}" if che else "")], "moi": []}
            pg.wait_for_timeout(500)
            nk = pg.nk[moc:]
            try:
                sau = pg.evaluate("() => window.__nb.sau()")
            except Exception:  # trang đã tải lại hẳn
                pg.wait_for_timeout(600)
                sau = {"viec": ["dia-chi"], "mat_tieu_diem": False, "trang_trang": False, "tran": 0, "dia": pg.url}
            viec = sorted(set(sau["viec"]) | {v for k, v in nk if k == "viec"} | ({"mang"} if any(k == "mang" for k, _ in nk) else set()))
            loi = [v for k, v in nk if k == "loi"]
            if sau["trang_trang"]:
                loi.append("trang trắng sau khi bấm")
            if sau["tran"]:
                loi.append(f"tràn ngang {sau['tran']} px sau khi bấm")
            ban_bo_may = any(k == "mang" and re.match(r"(POST|PUT|PATCH|DELETE) /api/sw/", v) for k, v in nk)
            moi = []
            if pg.url.split("?")[0] == dia0.split("?")[0]:
                moi = [n for n in pg.evaluate("() => window.__nb.quet()") if n["khoa"] not in cu]
            if loi or not viec:
                (self.ra / "anh").mkdir(parents=True, exist_ok=True)
                ten = re.sub(r"[^\w-]+", "-", f"{man['ma']}-{nut['ten'] or nut['the']}")[:70] + f"-{abs(hash(nut['khoa'])) % 9999}.png"
                pg.screenshot(path=str(self.ra / "anh" / ten))
                nut["anh"] = ten
            return {
                "ket_qua": "loi" if loi else ("phan-hoi" if viec else "khong-phan-hoi"), "viec": viec, "bang_chung": loi, "moi": moi,
                "canh_bao": ["mất tiêu điểm: nút biến mất, tiêu điểm rơi về đầu trang"] if sau["mat_tieu_diem"] else [],
                "ghi": any(k == "mang" and re.match(r"(POST|DELETE) /api/", v) for k, v in nk), "ban_bo_may": ban_bo_may, "den": sau["dia"] if sau["dia"] != dia0 else "",
            }
        finally:
            ctx.close()

    def quet_dau(self, man: dict) -> tuple[dict, list[dict]]:
        """Mở màn hình, chụp ảnh, liệt kê nút. Trả (bản ghi của màn hình, các nút)."""
        r = {"man": man["ma"], "mang": man.get("mang", ""), "nut": "(mở màn hình)", "duong": []}
        try:
            ctx, pg = self.mo(man, [])
        except Exception as e:
            return {**r, "ket_qua": "loi", "bang_chung": [str(e).split("\n")[0][:300]]}, []
        dau = pg.evaluate("() => window.__nb.quet()")
        loi = [v for k, v in pg.nk if k == "loi"]
        tran = pg.evaluate("() => document.documentElement.scrollWidth - innerWidth")
        (self.ra / "anh").mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(self.ra / "anh" / f"_{man['ma']}.png"), full_page=True)
        ctx.close()
        return {**r, "ket_qua": "loi" if loi or tran > 1 else "phan-hoi", "bang_chung": loi + ([f"tràn ngang {tran} px"] if tran > 1 else []), "so_nut": len(dau)}, dau

    def xet(self, man: dict, duong: list[str], n: dict, so: "SoTay") -> tuple[dict, list[dict]]:
        """Bấm một nút (hoặc ghi lý do không bấm). Trả (bản ghi, các nút mới hiện ra)."""
        r = {"man": man["ma"], "mang": man.get("mang", ""), "nut": n["ten"] or f"<{n['the']} {n['loai']}>", "khoa": n["khoa"], "duong": duong, "co": f"{n['rong']}x{n['cao']}"}
        cb = [] if n["ten"] else ["không có tên cho trình đọc màn hình"]
        if min(n["rong"], n["cao"]) < 24 and not n["trong_dong"] and n["loai"] != "range":
            cb.append(f"vùng bấm nhỏ {n['rong']}x{n['cao']} px")
        r["canh_bao"] = cb
        ly = so.ly_do_bo(man["ma"], duong, n)
        if not ly and n["tat"]:
            ly = "nút đang bị tắt"
        if not ly and n["chi_doc"]:
            ly = "ô chỉ đọc"
        if not ly:
            ly = next((x for m, x in KHONG_BAM if re.search(m, n["khoa"], re.I)), "")
        if not ly and n["mot_muc"]:
            ly = "danh sách chỉ có một lựa chọn"
        if not ly and n["loai"] == "file":
            ly = "ô chọn tệp; có kịch bản riêng"
        if not ly and n["href"] and not n["href"].startswith("/"):
            ly = f"liên kết ngoài: {n['href'][:160]}"
        if ly:
            return {**r, "ket_qua": "khong-bam", "ly_do": ly}, []
        for lan in range(2):  # lỗi hay "không phản hồi" chỉ tính khi bấm lại từ đầu vẫn thế
            try:
                k = self.bam(man, duong, n)
            except Exception as e:
                k = {"ket_qua": "loi", "bang_chung": [f"script: {str(e).split(chr(10))[0][:240]}"], "moi": []}
            if k["ket_qua"] == "phan-hoi" or lan:
                break
            if self.may:
                self.may.lam_sach(bool(k.get("ban_bo_may")))
        moi = k.pop("moi", [])
        r.update({**k, "canh_bao": cb + k.get("canh_bao", [])}, **({"anh": n["anh"]} if "anh" in n else {}))
        if r["ket_qua"] == "khong-phan-hoi" and (n["chon_san"] or (n["href"] and "#" in n["href"])):
            r["ly_do"] = "đang được chọn sẵn hoặc đang ở trang đó"
        if self.may:
            if r.get("ghi") and n["the"] == "button" and r["ket_qua"] == "phan-hoi" and not r.get("ban_bo_may"):
                mot = self.may.dem()
                self.may.lam_sach(False)
                self.bam(man, duong, n, kep=True)
                lech = {c: (mot.get(c), v) for c, v in self.may.dem().items() if v > (mot.get(c) or 0)}
                if lech:
                    r["canh_bao"].append(f"bấm đúp tạo thêm bản ghi: {lech}")
            self.may.lam_sach(bool(r.get("ban_bo_may")))
        return r, moi


class SoTay:
    """Điều các luồng cùng nhớ: nút đã thấy, khuôn đã bấm, việc còn chờ, kết quả."""

    def __init__(self, mans: list[dict], tep: Path):
        self.khoa, self.tep = threading.Lock(), tep
        self.viec: Queue = Queue()
        self.con = len(mans)
        self.kq: list[dict] = []
        self.dem: dict[tuple, int] = {}
        self.chung: set[str] = set()
        self.biet: dict[str, set] = {m["ma"]: set() for m in mans}
        for m in mans:
            self.viec.put((m, None, None))

    def ly_do_bo(self, ma: str, duong: list[str], n: dict) -> str:
        # Khung ngoài (thanh điều hướng, nút nổi) và phần trong hộp thoại chỉ bấm một lần cho cả lượt chạy
        chung = f"vo|{n['khuon']}" if n["vo"] else (f"hop|{n['khuon']}" if duong else "")
        with self.khoa:
            if chung and chung in self.chung:
                return "đã bấm ở màn hình khác"
            if chung:
                self.chung.add(chung)
            k = (ma, n["khuon"])
            self.dem[k] = self.dem.get(k, 0) + 1
            return "cùng khuôn với nút đã bấm" if self.dem[k] > GIONG_NHAU else ""

    def xong(self, man: dict, duong: list[str], r: dict, moi: list[dict]) -> None:
        with self.khoa:
            biet = self.biet[man["ma"]]
            if len(duong) < man.get("cap", 3):
                for n in moi:
                    if n["khoa"] not in biet:  # đóng hộp thoại làm nút cũ "hiện ra" lần nữa: không quét lại
                        self.con += 1
                        self.viec.put((man, duong, n))
            biet |= {n["khoa"] for n in moi}
            self.kq.append(r)
            self.con -= 1
            if len(self.kq) % 20 == 0 or not self.con:
                self.tep.write_text(json.dumps(self.kq, ensure_ascii=False, indent=1), "utf-8")
                print(f"đã xét {len(self.kq)}, còn {self.con}", file=sys.stderr, flush=True)


def lam_het(t: ThoBam, so: SoTay) -> None:
    while so.con > 0:
        try:
            man, duong, n = so.viec.get(timeout=0.3)
        except Empty:
            continue
        try:
            r, moi = t.quet_dau(man) if n is None else t.xet(man, duong, n, so)
            if n is None and t.may:  # các bước mở màn hình (vd. làm hết bài) cũng ghi dữ liệu
                t.may.lam_sach(any("sw-sp-begin" in b or "sw-wr-begin" in b for b in man.get("buoc", [])))
        except Exception as e:  # máy thử hỏng giữa chừng: ghi lại, dựng máy mới, không để các luồng kia chờ mãi
            r, moi = {"man": man["ma"], "mang": man.get("mang", ""), "nut": n["ten"] if n else "(mở màn hình)", "duong": duong or [], "ket_qua": "loi", "bang_chung": [f"script: {str(e)[:240]}"]}, []
            print(f"máy thử hỏng: {str(e)[:200]}", file=sys.stderr, flush=True)
            if t.may:
                t.may.tat()
                t.may.bat()
        so.xong(man, [] if n is None else duong + [n["khoa"]], r, moi)


def chay(a) -> int:
    from playwright.sync_api import sync_playwright

    mans = json.loads(Path(a.man_hinh).read_text("utf-8"))
    if a.cap:
        mans = [{**m, "cap": a.cap} for m in mans]
    if a.chi:
        mans = [m for m in mans if m["ma"] in a.chi.split(",")]
    ra = Path(a.ra).resolve()
    ra.mkdir(parents=True, exist_ok=True)
    so = SoTay(mans, ra / "nut.json")
    t0 = time.time()

    def tho(i: int) -> None:
        may = May(Path(a.goi).resolve(), Path(a.du_lieu).resolve() if a.du_lieu else None, ra / f"dl-{i}", a.mang == "mat-internet")
        try:
            with sync_playwright() as p:
                b = mo_trinh_duyet(p)
                lam_het(ThoBam(b, may, a, ra), so)
                b.close()
        finally:
            may.tat()
            shutil.rmtree(ra / f"dl-{i}", ignore_errors=True)

    with ThreadPoolExecutor(a.tho) as ex:
        list(ex.map(tho, range(a.tho)))
    tat_ca = so.kq
    dem = {k: sum(r["ket_qua"] == k for r in tat_ca) for k in ("phan-hoi", "khong-phan-hoi", "loi", "khong-bam")}
    print(json.dumps({"man_hinh": len(mans), "nut": len(tat_ca), **dem, "giay": round(time.time() - t0)}, ensure_ascii=False))
    return 0


TRANG_TU_KIEM = """<!doctype html><meta charset="utf-8"><title>Tự kiểm</title><body><main id="app-main"><p>Trang tự kiểm của script bấm nút.</p>
<p id="dh">0</p><div id="d"><b data-dong>dòng dữ liệu</b></div><p id="o"></p>
<button onclick="o.textContent='xong'">Đổi chữ</button> <button>Nút chết</button> <button onclick="throw new Error('hỏng')">Ném lỗi</button>
<button onclick="new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=').play().catch(()=>{})">Phát tiếng</button>
<button onclick="navigator.clipboard.writeText('a').catch(()=>{})">Chép</button> <button onclick="f.click()">Mở chọn tệp</button><input id="f" type="file" style="display:none">
<button onclick="const a=document.createElement('a');a.href=window.URL.createObjectURL(new Blob(['x']));a.download='x.txt';a.click()">Tải tệp</button>
<button onclick="o.textContent='x'"></button> <button style="width:16px;height:16px;padding:0;font-size:8px" onclick="o.textContent='nhỏ'">Nhỏ</button>
<button disabled>Bị tắt</button> <button onclick="document.querySelector('[data-dong]').remove()">Xoá dòng</button>
<button onclick="o.textContent=document.querySelector('[data-dong]').textContent">Đọc dòng</button>
<button onclick="h.showModal()">Mở hộp</button><dialog id="h"><p>Hộp</p><button>Chết trong hộp</button><button onclick="h.close()">Đóng</button></dialog>
<button onclick="document.body.style.width='3000px'">Làm tràn</button>
</main><script>setInterval(()=>{dh.textContent=+dh.textContent+1},100)</script>"""

MONG_DOI = {
    "Đổi chữ": "phan-hoi", "Nút chết": "khong-phan-hoi", "Ném lỗi": "loi", "Phát tiếng": "phan-hoi", "Chép": "phan-hoi", "Mở chọn tệp": "phan-hoi", "Tải tệp": "phan-hoi",
    "Nhỏ": "phan-hoi", "Bị tắt": "khong-bam", "Xoá dòng": "phan-hoi", "Đọc dòng": "phan-hoi", "Mở hộp": "phan-hoi", "Chết trong hộp": "khong-phan-hoi", "Đóng": "phan-hoi", "Làm tràn": "loi",
}


def tu_kiem(a) -> int:
    from playwright.sync_api import sync_playwright

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(TRANG_TU_KIEM.encode() if self.path == "/" else b"")

        def log_message(self, *_):
            pass

    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    ra = Path(a.ra or ROOT / ".tmp" / "nut-bam-tu-kiem").resolve()
    with sync_playwright() as p:
        b = mo_trinh_duyet(p)
        so = SoTay([{"ma": "tu-kiem", "dia_chi": "", "goc": f"http://127.0.0.1:{s.server_port}"}], ra / "nut.json")
        lam_het(ThoBam(b, None, a, ra), so)
        b.close()
    s.shutdown()
    kq = so.kq
    theo = {k["nut"]: k for k in kq}
    sai = [f"{t}: mong {m}, được {(theo.get(t) or {}).get('ket_qua')} {(theo.get(t) or {}).get('viec', '')}" for t, m in MONG_DOI.items() if (theo.get(t) or {}).get("ket_qua") != m]
    if not any("không có tên" in c for k in kq for c in k.get("canh_bao", [])):
        sai.append("không cảnh báo nút không tên")
    if not any("vùng bấm nhỏ 16x16" in c for c in (theo.get("Nhỏ") or {}).get("canh_bao", [])):
        sai.append("không cảnh báo nút 16 px")
    if not a.ra:
        shutil.rmtree(ra, ignore_errors=True)
    print(json.dumps({"tu_kiem": "đạt" if not sai else "TRƯỢT", "so_nut": len(kq), "sai": sai}, ensure_ascii=False))
    return 1 if sai else 0


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Bấm mọi nút của các màn hình Nhịp")
    ap.add_argument("--tu-kiem", action="store_true")
    ap.add_argument("--man-hinh")
    ap.add_argument("--ra")
    ap.add_argument("--goi", default=str(ROOT))
    ap.add_argument("--du-lieu")
    ap.add_argument("--rong", default="1366x768")
    ap.add_argument("--nen", choices=["light", "dark"], default="light")
    ap.add_argument("--mang", choices=["co", "mat-internet"], default="co")
    ap.add_argument("--tho", type=int, default=4)
    ap.add_argument("--cap", type=int, help="ghi đè số tầng quét của mọi màn hình (lượt so khác biệt dùng 1)")
    ap.add_argument("--chi", help="chỉ các mã màn hình này, cách nhau bằng dấu phẩy")
    a = ap.parse_args()
    if a.tu_kiem:
        return tu_kiem(a)
    if not a.man_hinh or not a.ra:
        ap.error("cần --man-hinh và --ra (hoặc --tu-kiem)")
    return chay(a)


if __name__ == "__main__":
    sys.exit(main())
