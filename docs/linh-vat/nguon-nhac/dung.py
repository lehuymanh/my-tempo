"""dung.py  Gộp con/*.svg, con/*.css, nhac/ra/* thành trang/ra/ (đủ tệp để đưa lên)."""
import json, re, shutil, sys
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8"); G = Path(__file__).parent; R = G / "trang/ra"; R.mkdir(exist_ok=True)
CON = {"ket": ("Két", "Vịt mòng két ngoài ao sen. Ồn ào nhất nhóm, kêu xong lại rúc đầu ngủ."), "mun": ("Mun", "Mèo mun bên cửa sổ đêm. Tới giờ là gõ chân lên kính đòi học."), "corgi": ("Bơ", "Chó corgi lắc mông. Vui với mọi thứ, nhất là khi bạn mở bài."),
 "tho": ("Bông", "Thỏ đánh trống con trong vườn cà rốt."), "canhcut": ("Tuyết", "Cánh cụt quàng khăn, lắc chuông trên băng."), "capy": ("Bưởi", "Capybara ngâm suối nóng, quả quýt trên đầu. Không gì làm nó vội."),
 "ech": ("Cốm", "Ếch gảy đàn trên lá sen sau mưa."), "gautruc": ("Măng", "Gấu trúc gõ chuông tre, ngủ cũng ôm tre.")}
NH = {"lonton": ("Lon ton", "Huýt sáo, ghi-ta và vỗ tay. Nhạc của Két.", 1), "phodem": ("Phố đêm", "Kèn clarinet lững thững, búng tay. Nhạc của Mun.", 1), "dieuhanh": ("Diễu hành", "Sáo, kèn tuba và tiếng sủa. Nhạc của Bơ.", 1), "vuon": ("Vườn cà rốt", "Đàn gõ nhún nhảy, chút chít. Nhạc của Bông.", 1),
 "chuongtuyet": ("Chuông tuyết", "Nhạc ba bước, lấp lánh, có lục lạc. Nhạc của Tuyết.", 1.5), "suoiquyt": ("Suối quýt", "Đàn tranh Nhật và nhịp chậm. Dịu nhất, nhạc của Bưởi.", 1), "daomua": ("Đảo mưa", "Trống thép vùng đảo, ếch kêu chen. Nhạc của Cốm.", 1), "rungtre": ("Rừng tre", "Sáo quạt, đàn ngón cái, tiếng gỗ. Nhạc của Măng.", 1)}
co = {k: v for k, v in CON.items() if (G / f"con/{k}.svg").exists() and (G / f"con/{k}.css").exists()}
lv = {"CON": {k: {"ten": t, "ta": d, "svg": re.sub(r">\s+<", "><", (G / f"con/{k}.svg").read_text("utf-8")).strip()} for k, (t, d) in co.items()}, "NHAC": {k: {"ten": t, "ta": d, "nhun": n, **json.loads((G / f"nhac/ra/{k}.json").read_text())} for k, (t, d, n) in NH.items()}}
(R / "du-lieu.js").write_text("window.LV=" + json.dumps(lv, ensure_ascii=False, indent=0) + ";", "utf-8")
(R / "con.css").write_text("\n".join((G / f"con/{k}.css").read_text("utf-8") for k in co), "utf-8")
shutil.copy(G / "trang/khung.html", R / "index.html"); shutil.copy(G / "trang/trang.js", R / "trang.js")
for f in (G / "nhac/ra").glob("*.mp3"): shutil.copy(f, R / f.name)
print("con:", list(co), "tệp:", len(list(R.iterdir())), "tổng KB:", sum(f.stat().st_size for f in R.iterdir()) // 1024)
