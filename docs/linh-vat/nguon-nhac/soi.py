"""soi.py <id> [trạng-thái ...]  Soi con/<id>.svg + con/<id>.css: kiểm luật rồi chụp anh/<id>.png (mỗi hàng một trạng thái, 6 thời điểm)."""
import re, sys, time, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
import io
sys.stdout.reconfigure(encoding="utf-8"); G = Path(__file__).parent; i = sys.argv[1]; tt = sys.argv[2:] or ["idle", "ring", "sleep", "snooze", "cheer", "hop", "held", "land"]
svg = (G / f"con/{i}.svg").read_text("utf-8"); css = (G / f"con/{i}.css").read_text("utf-8"); loi = []
if not re.match(rf'\s*<svg class="thu {i}" viewBox="0 0 400 400" data-s="idle"', svg): loi.append(f'thẻ svg phải mở đầu đúng: <svg class="thu {i}" viewBox="0 0 400 400" data-s="idle" ...')
for x in re.findall(r'\bid="([^"]+)"', svg):
    if not x.startswith(i + "-"): loi.append(f"id {x} thiếu tiền tố {i}-")
if len(re.findall(r'<g class="canh"', svg)) != 1 or len(re.findall(r'<g class="con"', svg)) != 1: loi.append('phải có đúng một <g class="canh"> (cảnh nền) và một <g class="con"> (nhân vật)')
if re.search(r"<(script|image|foreignObject|animate|filter|style)\b|href=\"(?!#)|url\((?!#)", svg + css): loi.append("có thẻ hoặc liên kết bị cấm")
if re.search(r"\bfilter\s*:|mix-blend|backdrop", css): loi.append("không dùng filter/blend")
tran = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
for ten, than in re.findall(r"@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}", tran):
    if not ten.startswith(i + "-"): loi.append(f"keyframes {ten} thiếu tiền tố {i}-")
    xau = {p for b in re.findall(r"\{([^{}]*)\}", than) for p in re.findall(r"([\w-]+)\s*:", b)} - {"transform", "opacity", "animation-timing-function"}
    if xau: loi.append(f"keyframes {ten} đổi thuộc tính ngoài transform/opacity: {xau}")
for sel in re.findall(r"([^{}]+)\{", re.sub(r"@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*\s*\}", "", tran)):
    for s in re.split(r",(?![^(]*\))", sel):
        if s.strip() and not s.strip().startswith((f".{i}", "@")): loi.append(f"bộ chọn thiếu .{i}: {s.strip()[:60]}")
print("cỡ svg", len(svg), "css", len(css), "| LỖI LUẬT:" if loi else "| luật: đạt", *loi, sep="\n  " if loi else " ")
khoa = G / ".khoa"
for _ in range(300):  # mỗi lúc chỉ một trình duyệt chụp, để máy khỏi quá tải
    try: os.close(os.open(khoa, os.O_CREAT | os.O_EXCL)); break
    except FileExistsError:
        if time.time() - khoa.stat().st_mtime > 60: khoa.unlink(missing_ok=True)
        time.sleep(.4)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="msedge", headless=True); p = b.new_page(viewport={"width": 400, "height": 400}); lt = []; p.on("pageerror", lambda e: lt.append(str(e)))
        p.set_content(f'<style>body{{margin:0;--b:.46s}}svg{{width:400px;height:400px;display:block}}svg *{{transform-box:view-box}}[data-dao="1"] .canh{{display:none}}{css}</style>{svg}')
        O = 300; T = [60, 260, 480, 760, 1150, 1700]; sh = Image.new("RGB", (O * 6, O * len(tt)), "white")
        for r, s in enumerate(tt):
            p.evaluate("s=>{const v=document.querySelector('svg');v.dataset.s='';void v.getBoundingClientRect();v.dataset.s=s}", s); p.evaluate("s=>{const d=['hop','held','land'].includes(s);document.body.dataset.dao=d?1:0;document.body.style.background=d?'#eef1ee':'#fff'}", s); p.wait_for_timeout(30)
            for k, t in enumerate(T):
                n = p.evaluate("t=>{const a=document.getAnimations();for(const x of a){x.pause();x.currentTime=t}return a.filter(x=>x.animationName).length}", t)
                im = Image.open(io.BytesIO(p.screenshot())).convert("RGB").resize((O, O)); ImageDraw.Draw(im).text((6, 4), f"{s} {t}ms", fill="black"); sh.paste(im, (k * O, r * O))
            print(f"  {s}: {n} chỗ cử động")
            p.evaluate("document.getAnimations().forEach(a=>a.cancel())")
        sh.save(G / f"anh/{i}.png"); b.close(); print("ảnh:", G / f"anh/{i}.png", lt or "")
finally: khoa.unlink(missing_ok=True)
