#!/usr/bin/env python3
"""Đo và xem linh vật bằng trình duyệt thật (Chromium qua Playwright) cho tools/linh-vat.mjs (kiem, xem). Chỉ chạy trên máy phát triển
(Python + Playwright + Pillow trong engine/.venv), không vào gói phát hành (tools/package.mjs DEV_ONLY).

    python tools/linh-vat/dung.py thu                                  kiểm Chromium chạy được (thoát 0 nếu được)
    python tools/linh-vat/dung.py do  --goc <gốc> --con ket,mun        in JSON số đo cho từng con
    python tools/linh-vat/dung.py xem --goc <gốc> --con ket --ra x.png ghép ảnh 8 dáng × nhiều thời điểm, nền sáng và tối, ba cỡ thật

Mỗi con được nạp từ <gốc>/assets/linh-vat/hinh/<mã>.js và .css, đặt trong một khối .linh-vat dùng đúng css/linh-vat.css của Nhịp
(nên .canh và .che bị ẩn như khi đi dạo). Hoạt ảnh được tạm dừng rồi đặt currentTime; transition tắt để chụp đúng thời điểm.
"""
import argparse
import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
POSES = ['idle', 'ring', 'sleep', 'snooze', 'cheer', 'hop', 'held', 'land']
# thời điểm lấy mẫu (ms) cho từng dáng: đủ phủ một vòng (hoặc màn mở đầu của cheer, land)
TIMES = {
    'idle': [300, 1500, 2900, 4300], 'ring': [0, 230, 460, 690], 'sleep': [0, 900, 1800, 2700], 'snooze': [0, 900, 1800, 2700],
    'cheer': [150, 420, 800, 2200], 'hop': [0, 130, 260, 390], 'held': [0, 330, 650, 980], 'land': [60, 120, 250, 500],
}
BG = {'sang': (244, 241, 234), 'toi': (21, 23, 28)}   # nền sáng, tối của Nhịp (css/tokens.css), xấp xỉ
FRAME = 400
SOLID = 200     # alpha coi là "đặc" (bóng mờ dưới chân không tính)
VISIBLE = 40


def read_ds(goc):
    return json.load(open(os.path.join(goc, 'assets', 'linh-vat', 'danh-sach.json'), encoding='utf8'))


def load_con(goc, ma):
    d = os.path.join(goc, 'assets', 'linh-vat', 'hinh')
    js = open(os.path.join(d, ma + '.js'), encoding='utf8').read()
    m = re.search(r'hinhLinhVat\[?\.?"?' + re.escape(ma) + r'"?\]?\s*=\s*(".*");\s*$', js, re.S)
    if not m:
        m = re.search(r'=\s*(".*");\s*$', js, re.S)
    return json.loads(m.group(1)), open(os.path.join(d, ma + '.css'), encoding='utf8').read()


def page_html(svg, css, app_css, bg, size=FRAME, mode='full'):
    return (
        '<!doctype html><meta charset=utf-8><style>'
        f'html,body{{margin:0;background:{bg};overflow:hidden}}'
        '*{transition:none!important}' + app_css
        + f'.linh-vat{{--lv-c:{size}px;position:absolute;left:0;top:0;transform:none;opacity:1}}'
        + css + f'</style><div class="linh-vat" data-m="{mode}">{svg}</div>'
    )


JS_SET = """([pose, t]) => {
  const v = document.querySelector('svg.thu');
  v.removeAttribute('data-s'); void v.getBoundingClientRect(); v.dataset.s = pose;
  const A = v.getAnimations({ subtree: true });
  A.forEach(a => { a.pause(); a.currentTime = t; });
  return A.length;
}"""
JS_INFO = """([pose, sels]) => {
  const v = document.querySelector('svg.thu');
  v.dataset.s = pose;
  const vis = (e) => { let o = 1, n = e; while (n && n !== v.parentNode) { const c = getComputedStyle(n); if (c.display === 'none' || c.visibility === 'hidden') return false; o *= parseFloat(c.opacity); n = n.parentNode; } if (o < 0.1) return false; const b = e.getBoundingClientRect(); return b.height > 1.5 && b.width > 1.5; };
  const out = {};
  for (const s of sels) out[s] = Array.from(v.querySelectorAll(s)).map(vis);
  return out;
}"""
JS_TIMING = """(pose) => {
  const v = document.querySelector('svg.thu');
  v.removeAttribute('data-s'); void v.getBoundingClientRect(); v.dataset.s = pose;
  return v.getAnimations({ subtree: true }).map(a => { const t = a.effect.getComputedTiming(); return [t.duration, String(t.iterations), t.delay]; });
}"""


def cap(pg, pose, t):
    from PIL import Image
    pg.evaluate(JS_SET, [pose, t])
    return Image.open(io.BytesIO(pg.screenshot(omit_background=True, clip={'x': 0, 'y': 0, 'width': FRAME, 'height': FRAME}))).convert('RGBA')


def bbox(img, thr):
    a = img.getchannel('A').point(lambda v: 255 if v >= thr else 0)
    return a.getbbox()


def coverage(img, thr):
    h = img.getchannel('A').histogram()
    return sum(h[thr:]) / float(FRAME * FRAME)


def on(img, rgb):
    from PIL import Image
    bg = Image.new('RGBA', img.size, rgb + (255,))
    return Image.alpha_composite(bg, img).convert('RGB')


def diff_ratio(a, b):
    """Tỉ lệ điểm ảnh khác rõ (kênh nào lệch > 40) giữa hai hình, trên nền xám trung tính."""
    from PIL import ImageChops
    d = ImageChops.difference(on(a, (128, 128, 128)), on(b, (128, 128, 128))).convert('L')
    return sum(d.histogram()[41:]) / float(FRAME * FRAME)


def lo_ra(pg, pose, t, sel):
    """Số điểm ảnh mà bộ phận `sel` thật sự lộ ra (chụp có và không có nó): bị bộ phận khác che hết thì bằng 0."""
    an = "([s, v]) => document.querySelectorAll('svg.thu').forEach(g => g.querySelectorAll(s).forEach(e => { e.style.visibility = v; }))"
    a = cap(pg, pose, t)
    pg.evaluate(an, [sel, 'hidden'])
    b = cap(pg, pose, t)
    pg.evaluate(an, [sel, ''])
    return round(diff_ratio(a, b) * FRAME * FRAME)


def lum(c):
    def f(v):
        v /= 255.0
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])


def edge_contrast(img, bgc):
    """Tỉ lệ điểm viền (điểm đặc có hàng xóm trong suốt) có độ tương phản WCAG ≥ 1.5 và ≥ 3 so với nền; kèm trung vị."""
    from PIL import ImageFilter, ImageChops
    a = img.getchannel('A')
    solid = a.point(lambda v: 255 if v >= SOLID else 0)
    inner = solid.filter(ImageFilter.MinFilter(3))
    edge = ImageChops.subtract(solid, inner)
    comp = on(img, bgc)
    lb = lum(bgc)
    px = comp.load()
    ex = edge.load()
    rs = []
    for y in range(FRAME):
        for x in range(FRAME):
            if ex[x, y]:
                l = lum(px[x, y])
                hi, lo = max(l, lb), min(l, lb)
                rs.append((hi + 0.05) / (lo + 0.05))
    if not rs:
        return {'n': 0, 'p15': 0.0, 'p3': 0.0, 'med': 0.0}
    rs.sort()
    return {'n': len(rs), 'p15': sum(1 for r in rs if r >= 1.5) / len(rs), 'p3': sum(1 for r in rs if r >= 3) / len(rs), 'med': rs[len(rs) // 2]}


def mean_luma(img, box):
    from PIL import ImageStat
    c = on(img, BG['sang']).crop(box).convert('L')
    return ImageStat.Stat(c).mean[0] / 255.0


def flashes(series, fps):
    """Số lần "nháy" mỗi giây: cặp đổi chiều ngược nhau, mỗi lần đổi ≥ 0.1 độ sáng trung bình (WCAG 2.3.1, rút gọn)."""
    if len(series) < 3:
        return 0.0, 0.0
    swings = []
    last = series[0]
    direction = 0
    for v in series[1:]:
        d = v - last
        if abs(d) >= 0.1:
            s = 1 if d > 0 else -1
            if s != direction:
                swings.append(s)
                direction = s
            last = v
    secs = len(series) / float(fps)
    return (max(0, len(swings) - 1) / 2.0) / secs, max(series) - min(series)


def do_con(br, goc, app_css, c):
    ma = c['ma']
    svg, css = load_con(goc, ma)
    pg = br.new_page(viewport={'width': FRAME, 'height': FRAME})
    pg.set_content(page_html(svg, css, app_css, 'transparent'))
    R = {'ma': ma, 'poses': {}, 'mep': {}, 'mat': {}, 'bay': [], 'on_dinh': {}, 'nhap_nhay': {}, 'hoat_anh': {}}
    imgs = {}
    # --- nạp hình ở mọi dáng
    for pose in POSES:
        samples = []
        for t in TIMES[pose]:
            im = cap(pg, pose, t)
            samples.append((t, im))
        bbs = [bbox(im, VISIBLE) for _, im in samples]
        sol = [bbox(im, SOLID) for _, im in samples]
        R['poses'][pose] = {
            't': TIMES[pose], 'bbox': [list(b) if b else None for b in bbs], 'solid': [list(b) if b else None for b in sol],
            'cov': [round(coverage(im, SOLID), 4) for _, im in samples],
        }
        imgs[pose] = samples
        marg = []
        for b in bbs:
            if b:
                marg.append(min(b[0], b[1], FRAME - b[2], FRAME - b[3]))
        R['mep'][pose] = min(marg) if marg else 0
        tm = pg.evaluate(JS_TIMING, pose)
        R['hoat_anh'][pose] = {'so': len(tm), 'vo_han': sum(1 for x in tm if x[1] == 'Infinity'), 'thoi_luong': sorted({round(x[0]) for x in tm if x[0]})}
    # --- chân (idle): đáy của phần đặc thấp nhất
    bots = [b[3] for b in R['poses']['idle']['solid'] if b]
    R['chan'] = {'idle_dao': max(bots) + 1 if bots else 0, 'idle_min': min(bots) + 1 if bots else 0}
    # --- khác biệt giữa các dáng: khung "đại diện" = khung lệch nhiều nhất so với idle[0]
    base = imgs['idle'][0][1]
    rep = {}
    for pose in POSES:
        best = None
        for t, im in imgs[pose]:
            d = diff_ratio(base, im)
            if best is None or d > best[0]:
                best = (d, im)
        rep[pose] = best
    R['khac_idle'] = {p: round(rep[p][0], 4) for p in POSES if p != 'idle'}
    pairs = {}
    for i, a in enumerate(POSES):
        for b in POSES[i + 1:]:
            if a == 'idle' or b == 'idle':
                continue
            # so cùng thời điểm đầu tiên của hai dáng khi lấy khung lệch nhiều: dùng khung đại diện
            pairs[f'{a}|{b}'] = round(diff_ratio(rep[a][1], rep[b][1]), 4)
    pairs['sleep|snooze_cung_t'] = round(diff_ratio(imgs['sleep'][2][1], imgs['snooze'][2][1]), 4)
    R['khac_cap'] = pairs
    # --- mắt nhắm khi ngủ (chọn bằng danh-sach.json: mat)
    sel = c.get('mat') or '.mo'
    for pose in ['idle', 'sleep', 'snooze', 'cheer']:
        pg.evaluate(JS_SET, [pose, 1200])
        R['mat'][pose] = pg.evaluate(JS_INFO, [pose, [sel]])[sel]
    # --- con dựng từ bộ xương: tay (cánh) giơ lên khi ăn mừng phải thấy được, mắt không biến mất lúc cử động
    if c.get('kieu') == 'xuong':
        R['lo_ra'] = {'tay_dung': lo_ra(pg, 'idle', 300, '.tay'), 'tay_mung': [lo_ra(pg, 'cheer', t, '.tay') for t in (800, 1000, 2200)],
                      'mat': {p: min(lo_ra(pg, p, t, '.mat') for t in ts) for p, ts in (('ring', TIMES['ring']), ('hop', TIMES['hop']), ('held', TIMES['held']), ('land', (100, 150, 200, 250, 300, 500)))}}
    # --- .canh và .che ẩn khi đi dạo
    R['canh_che'] = pg.evaluate("""() => { const o = {}; for (const s of ['.canh', '.che']) { const e = document.querySelector('svg.thu ' + s); o[s] = e ? getComputedStyle(e).display : null; } o.con = !!document.querySelector('svg.thu .con'); return o; }""")
    # --- bay của hop: độ nâng theo thời gian (đáy phần đặc so với lúc ở đất)
    ground = R['chan']['idle_dao']
    hop = []
    for i in range(0, 53, 4):
        t = round(520 * i / 52.0, 1)
        im = cap(pg, 'hop', t)
        b = bbox(im, SOLID)
        hop.append([round(i / 52.0, 3), (ground - (b[3] + 1)) if b else 0])
    R['bay'] = hop
    R['hop_thoi_luong'] = sorted({round(x[0]) for x in pg.evaluate(JS_TIMING, 'hop') if x[0]})
    # --- tương phản trên nền sáng và tối (khung idle thứ hai)
    im = imgs['idle'][1][1]
    R['tuong_phan'] = {k: edge_contrast(im, v) for k, v in BG.items()}
    # --- nhấp nháy: lấy mẫu 15 khung/giây
    for pose, secs in [('idle', 3.0), ('ring', 2.0), ('cheer', 3.0), ('sleep', 3.0), ('hop', 1.0), ('held', 2.0)]:
        fps = 15
        box = None
        frames = []
        for k in range(int(secs * fps)):
            frames.append(cap(pg, pose, 1700 + k * 1000.0 / fps if pose in ('idle', 'sleep') else k * 1000.0 / fps))
        for f in frames:
            b = bbox(f, VISIBLE)
            if b:
                box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
        series = [mean_luma(f, box) for f in frames] if box else [0.0]
        fl, sw = flashes(series, fps)
        R['nhap_nhay'][pose] = {'lan_moi_giay': round(fl, 3), 'bien_do': round(sw, 4)}
    pg.close()
    # --- giảm chuyển động: data-m="off" đứng yên, không trống, không chạm mép
    pg = br.new_page(viewport={'width': FRAME, 'height': FRAME})
    pg.set_content(page_html(svg, css, app_css, 'transparent', mode='off'))
    for pose in POSES:
        pg.evaluate("p => { const v = document.querySelector('svg.thu'); v.removeAttribute('data-s'); void v.getBoundingClientRect(); v.dataset.s = p; }", pose)
        pg.wait_for_timeout(60)
        a = Image_of(pg)
        pg.wait_for_timeout(260)
        b = Image_of(pg)
        bb = bbox(a, VISIBLE)
        n_anim = pg.evaluate("() => document.querySelector('svg.thu').getAnimations({subtree:true}).filter(x => x.playState === 'running').length")
        R['on_dinh'][pose] = {'giong': diff_ratio(a, b) == 0.0, 'dang_chay': n_anim, 'bbox': list(bb) if bb else None, 'cov': round(coverage(a, SOLID), 4)}
    sels = c.get('mat') or '.mo'
    R['mat_tinh'] = {}
    for pose in ['idle', 'sleep']:
        pg.evaluate("p => { document.querySelector('svg.thu').dataset.s = p; }", pose)
        R['mat_tinh'][pose] = pg.evaluate(JS_INFO, [pose, [sels]])[sels]
    pg.close()
    return R


def Image_of(pg):
    from PIL import Image
    return Image.open(io.BytesIO(pg.screenshot(omit_background=True, clip={'x': 0, 'y': 0, 'width': FRAME, 'height': FRAME}))).convert('RGBA')


def tim_chromium():
    """Tìm Chromium có sẵn khi bản Playwright mặc định không có (vd. máy chỉ có một bản Chromium khác bản)."""
    import glob
    gocs = [os.environ.get('PLAYWRIGHT_BROWSERS_PATH', ''), os.path.expanduser('~/.cache/ms-playwright'),
            os.path.expandvars(r'%LOCALAPPDATA%\ms-playwright'), os.path.expanduser('~/Library/Caches/ms-playwright')]
    cands = []
    for g in [x for x in gocs if x and os.path.isdir(x)]:
        for pat in ('chromium-*/chrome-linux*/chrome', 'chromium/chrome-linux*/chrome', 'chromium-*/chrome-win*/chrome.exe',
                    'chromium-*/chrome-mac*/Chromium.app/Contents/MacOS/Chromium', 'chromium/*/chrome'):
            cands += sorted(glob.glob(os.path.join(g, pat)))
    return cands[-1] if cands else ''


def launch(p, chromium):
    kw = {'args': ['--no-sandbox']}
    if chromium:
        kw['executable_path'] = chromium
        return p.chromium.launch(**kw)
    try:
        return p.chromium.launch(**kw)
    except Exception:
        alt = tim_chromium()
        if not alt:
            raise
        kw['executable_path'] = alt
        return p.chromium.launch(**kw)


def cmd_thu(a):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        br = launch(p, a.chromium)
        pg = br.new_page()
        pg.set_content('<p>ok</p>')
        br.close()
    print('ok')
    return 0


def cmd_do(a):
    from playwright.sync_api import sync_playwright
    goc = os.path.abspath(a.goc)
    ds = read_ds(goc)
    want = [x for x in a.con.split(',') if x] or [c['ma'] for c in ds['con']]
    by = {c['ma']: c for c in ds['con']}
    app_css = open(os.path.join(ROOT, 'css', 'linh-vat.css'), encoding='utf8').read()
    out = []
    with sync_playwright() as p:
        br = launch(p, a.chromium)
        for ma in want:
            out.append(do_con(br, goc, app_css, by[ma]))
        br.close()
    print(json.dumps({'con': out}, ensure_ascii=False))
    return 0


def font(size):
    from PIL import ImageFont
    for f in ('DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 'arial.ttf', 'Arial.ttf'):
        try:
            return ImageFont.truetype(f, size)
        except Exception:
            continue
    return ImageFont.load_default()


def cmd_xem(a):
    from playwright.sync_api import sync_playwright
    from PIL import Image, ImageDraw
    goc = os.path.abspath(a.goc)
    ma = a.con.split(',')[0]
    svg, css = load_con(goc, ma)
    ds = read_ds(goc)
    c = next(x for x in ds['con'] if x['ma'] == ma)
    app_css = open(os.path.join(ROOT, 'css', 'linh-vat.css'), encoding='utf8').read()
    cell = 132
    lab = 74
    W = lab + 2 * 4 * cell + 8
    sizes = [84, 116, 150]
    top = 30 + 8 + 190
    H = top + len(POSES) * cell + 20 + 170 + 10
    sheet = Image.new('RGB', (W, H), (255, 255, 255))
    dr = ImageDraw.Draw(sheet)
    f1, f2 = font(13), font(11)
    with sync_playwright() as p:
        br = launch(p, a.chromium)
        # nền sáng và tối: hai nửa
        for k, (nm, bg) in enumerate(BG.items()):
            x0 = lab + k * 4 * cell + (4 if k else 0)
            dr.rectangle([x0, 30, x0 + 4 * cell - 1, H - 1], fill=bg)
            dr.text((x0 + 150, 8), f'nền {"sáng" if nm == "sang" else "tối"}', fill=(60, 60, 60) if nm == 'sang' else (200, 200, 200), font=f1)
        dr.text((6, 8), f'{ma}: {c["ten"]}, {c["loai"]}', fill=(30, 30, 30), font=f1)
        # cảnh (Cài đặt): khung 190 px, hiện cả .canh và .che
        pg = br.new_page(viewport={'width': 400, 'height': 400})
        pg.set_content(page_html(svg, css, app_css, '#fff') + '<style>.linh-vat .canh,.linh-vat .che{display:inline!important}</style>')
        pg.evaluate(JS_SET, ['idle', 1500])
        sc = Image.open(io.BytesIO(pg.screenshot(clip={'x': 0, 'y': 0, 'width': 400, 'height': 400}))).convert('RGB').resize((190, 190), Image.LANCZOS)
        sheet.paste(sc, (lab, 38))
        dr.text((6, 120), 'cảnh nền\n(Cài đặt)', fill=(40, 40, 40), font=f2)
        pg.close()
        pg = br.new_page(viewport={'width': 400, 'height': 400})
        for k, (nm, bg) in enumerate(BG.items()):
            pg.set_content(page_html(svg, css, app_css, 'rgb(%d,%d,%d)' % bg))
            x0 = lab + k * 4 * cell + (4 if k else 0)
            for r, pose in enumerate(POSES):
                if k == 0:
                    dr.text((6, top + r * cell + cell // 2 - 8), pose, fill=(30, 30, 30), font=f1)
                for i, t in enumerate(TIMES[pose]):
                    pg.evaluate(JS_SET, [pose, t])
                    im = Image.open(io.BytesIO(pg.screenshot(clip={'x': 0, 'y': 0, 'width': 400, 'height': 400}))).convert('RGB').resize((cell, cell), Image.LANCZOS)
                    sheet.paste(im, (x0 + i * cell, top + r * cell))
        pg.close()
        # ba cỡ thật (idle) trên nền sáng và tối
        y0 = top + len(POSES) * cell + 20
        for k, (nm, bg) in enumerate(BG.items()):
            x = lab + k * 4 * cell + 10
            for s in sizes:
                pg = br.new_page(viewport={'width': s, 'height': s})
                pg.set_content(page_html(svg, css, app_css, 'rgb(%d,%d,%d)' % bg, size=s))
                pg.evaluate(JS_SET, ['idle', 1500])
                im = Image.open(io.BytesIO(pg.screenshot(clip={'x': 0, 'y': 0, 'width': s, 'height': s}))).convert('RGB')
                sheet.paste(im, (x, y0 + (150 - s)))
                dr.text((x, y0 + 152), f'{s}px', fill=(120, 120, 120) if k == 0 else (170, 170, 170), font=f2)
                x += s + 14
                pg.close()
        br.close()
    os.makedirs(os.path.dirname(os.path.abspath(a.ra)), exist_ok=True)
    sheet.save(a.ra, optimize=True)
    print(a.ra)
    return 0


def main():
    for luong in (sys.stdout, sys.stderr):   # Windows: ống mặc định cp1252, không in được chữ Việt
        luong.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('lenh', choices=['thu', 'do', 'xem'])
    ap.add_argument('--goc', default=ROOT)
    ap.add_argument('--con', default='')
    ap.add_argument('--ra', default='xem.png')
    ap.add_argument('--chromium', default=os.environ.get('NHIP_CHROMIUM', ''))
    a = ap.parse_args()
    return {'thu': cmd_thu, 'do': cmd_do, 'xem': cmd_xem}[a.lenh](a)


if __name__ == '__main__':
    sys.exit(main())
