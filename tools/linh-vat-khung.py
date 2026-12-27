#!/usr/bin/env python3
"""Dựng khung hình linh vật cho cửa sổ báo thức (docs/ADR-009-bao-thuc.md).

Cửa sổ báo thức là cửa sổ WPF (tools/lib/alarm-window.mjs) không vẽ được SVG + CSS của linh vật, nên hình được dựng sẵn thành
chuỗi khung PNG trong suốt, xếp thành một tấm (sprite sheet) cho mỗi con mỗi dáng:

    assets/bao-thuc/khung/<ma>-<dang>.png   (ring, sleep, cheer, snooze; 256 màu; px × px mỗi khung; xếp theo hàng, `cols` cột)
    assets/bao-thuc/khung/khung.json        (px, cols, b lúc dựng, từng con từng dáng: n, vong, lap, tu, khep)

Công cụ này CHỈ chạy trên máy phát triển (Python + Playwright + Pillow trong engine/.venv), không vào gói phát hành
(tools/package.mjs DEV_ONLY). Chỉ chạy lại khi hình ở assets/linh-vat/hinh/ đổi; các khung đã dựng được commit.

    engine/.venv/bin/python tools/linh-vat-khung.py [--con ket,mun] [--dang ring,sleep] [--px 240] [--ra <thư mục>]
                                                    [--goc <thư mục gốc>] [--chromium <đường dẫn>] [--kiem]
    --goc    gốc chứa assets/linh-vat (danh-sach.json, hinh/); mặc định là kho này. `tools/linh-vat.mjs tao --ra …` dùng cờ này.
    --kiem   không dựng: đọc khung.json và kiểm (đủ mọi con trong danh-sach.json, đủ dáng, bảng nhạc, tệp có thật, tổng dung lượng, độ khép vòng lặp)

Cách dựng (mỗi con): nạp hình + CSS của con trong Chromium, đặt `data-s`, tạm dừng mọi hoạt ảnh CSS rồi chụp từng khung bằng cách đặt
`currentTime`. Hoạt ảnh cảnh (.canh) và lớp che (.che) bị ẩn như trong thiết kế. Vòng lặp khép: chọn độ dài vòng L sao cho nhiều hoạt ảnh
chia hết L nhất, hoạt ảnh lệch nhịp được chỉnh nhẹ thời lượng cho chia hết (không quá 30 %), hoạt ảnh quá chậm thì đứng yên; sau đó đo độ lệch
giữa khung "kế tiếp" (t = L) và khung đầu (`khep`, trung bình 0-255) và từ chối nếu quá ngưỡng. Khung nào chạm mép (cánh Két khi nhảy)
thì thu nhỏ cả con cho vừa, cùng một tỉ lệ cho mọi dáng để đổi dáng không bị nhảy cỡ.
"""
import argparse
import io
import json
import math
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CON_DIR = os.path.join(ROOT, 'assets', 'linh-vat', 'hinh')
OUT_DIR = os.path.join(ROOT, 'assets', 'bao-thuc', 'khung')
MASCOTS = []            # điền từ assets/linh-vat/danh-sach.json (nguồn duy nhất của danh sách con), xem set_root()
POSES = ['ring', 'sleep', 'cheer', 'snooze']
COLS = 8
# dáng → (fps, độ dài vòng tối thiểu/tối đa tính bằng ms, hoặc bội của một phách b)
FPS = {'ring': 20, 'cheer': 16, 'sleep': 8, 'snooze': 8}
KHEP_MAX = 3.0          # độ lệch trung bình 0-255 cho phép giữa khung t=L và khung đầu
MAX_TOTAL_BYTES = 6 * 1024 * 1024
MARGIN = 3              # px chừa quanh hình khi thu nhỏ cho khỏi chạm mép


def set_root(goc):
    """Đặt gốc (chứa assets/linh-vat/) cho CON_DIR, OUT_DIR và nạp danh sách con từ danh-sach.json."""
    global CON_DIR, OUT_DIR, MASCOTS
    CON_DIR = os.path.join(goc, 'assets', 'linh-vat', 'hinh')
    OUT_DIR = os.path.join(goc, 'assets', 'bao-thuc', 'khung')
    MASCOTS = [c['ma'] for c in read_ds(goc)['con']]


def read_ds(goc=ROOT):
    return json.load(open(os.path.join(goc, 'assets', 'linh-vat', 'danh-sach.json'), encoding='utf8'))


def read_tunes(goc=ROOT):
    """({ma con: (ma nhạc, bpm)}, {ma nhạc: {bpm, giay}}) từ assets/linh-vat/danh-sach.json (nguồn duy nhất của con và nhạc)."""
    d = read_ds(goc)
    tune = {n['ma']: {'bpm': int(n['bpm']), 'giay': round(float(n['giay']), 3)} for n in d['nhac']}
    out = {c['ma']: (c['nhac'], tune[c['nhac']]['bpm']) for c in d['con']}
    return out, tune


def load_con(ma):
    js = open(os.path.join(CON_DIR, ma + '.js'), encoding='utf8').read()
    m = re.search(r'hinhLinhVat\["' + ma + r'"\] = (".*");\s*$', js, re.S)
    svg = json.loads(m.group(1))
    css = open(os.path.join(CON_DIR, ma + '.css'), encoding='utf8').read()
    return svg, css


def page_html(svg, css, b, size, left, top, canvas):
    return (
        '<!doctype html><meta charset=utf-8><style>'
        f'html,body{{margin:0;background:transparent;--b:{b:.5f}s;overflow:hidden}}'
        f'#p{{position:absolute;left:{left:.3f}px;top:{top:.3f}px;width:{size:.3f}px;height:{size:.3f}px}}'
        f'svg.thu{{display:block;width:{size:.3f}px;height:{size:.3f}px;overflow:visible}}svg.thu *{{transform-box:view-box}}'
        '#p .canh,#p .che{display:none!important}' + css + f'</style><div id=p>{svg}</div>'
    )


# ---- Lập kế hoạch vòng lặp (hàm thuần, kiểm được không cần trình duyệt) ----

def plan_animation(d, L):
    """(chế độ, thời lượng mới, chi phí) cho một hoạt ảnh vô hạn thời lượng d khi vòng lặp dài L (ms)."""
    if d <= 0:
        return ('dung', d, 0.7)
    r = L / d
    k = max(1, round(r))
    nd = L / k
    dev = abs(math.log(nd / d))
    if dev < 0.0005:
        return ('giu', d, 0.0)
    if dev <= math.log(1.3):
        return ('chinh', nd, dev)
    return ('dung', d, 0.7)


def choose_loop(durations, lo, hi, only=None):
    """Chọn L trong [lo, hi] (ms) có tổng chi phí nhỏ nhất; hòa thì L nhỏ hơn. durations: danh sách thời lượng (ms).
    only: chỉ xét các L này (dáng reo: bội của một phách, để chuyển động khớp nhạc)."""
    if only:
        cands = {round(x, 3) for x in only}
    else:
        cands = {round(L, 3) for d in durations for j in (1, 2, 3, 4, 6, 8) for L in [d * j] if lo - 1e-6 <= L <= hi + 1e-6}
    if not cands:
        cands = {round(min(max(durations[0] if durations else lo, lo), hi), 3)}
    best = None
    for L in sorted(cands):
        cost = sum(plan_animation(d, L)[2] for d in durations) + L / 40000.0
        if best is None or cost < best[0] - 1e-9:
            best = (cost, L)
    return best[1]


def frame_count(L, fps):
    return max(2, round(L * fps / 1000.0))


# ---- Dựng ----

JS_COLLECT = """() => {
  window.__A = document.getAnimations().filter(a => !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.canh,.che')));
  return window.__A.map(a => { const t = a.effect.getComputedTiming(); return [a.constructor.name, t.duration, String(t.iterations), t.delay, t.endTime]; });
}"""
JS_SET = """([plan, t]) => { window.__A.forEach((a, i) => { const p = plan[i]; if (p[0] === 'chinh') a.effect.updateTiming({ duration: p[1] }); a.pause(); a.currentTime = p[0] === 'dung' ? p[2] : t; }); }"""


def set_pose(pg, pose):
    pg.evaluate("s=>{const v=document.querySelector('svg');v.removeAttribute('data-s');v.getBoundingClientRect();v.dataset.s=s}", pose)
    pg.wait_for_timeout(30)
    return pg.evaluate(JS_COLLECT)


def pose_plan(pose, info, b_ms):
    """Từ danh sách hoạt ảnh của dáng → (kế hoạch từng hoạt ảnh, L, T0, Ti, f0, m, fps)."""
    fps = FPS[pose]
    inf = [x for x in info if x[2] == 'Infinity' and x[0] == 'CSSAnimation']
    fin_end = [x[4] for x in info if x[2] != 'Infinity' and x[4] not in (None, float('inf'))]
    durs = [x[1] for x in inf]
    if pose == 'ring':
        lo, hi = 2 * b_ms * 0.99, 6 * b_ms * 1.01
    elif pose == 'cheer':
        lo, hi = 500, 2000
    else:
        lo, hi = 2400, 6000
    L = choose_loop(durs, lo, hi, only=[2 * b_ms, 3 * b_ms, 4 * b_ms, 6 * b_ms] if pose == 'ring' else None)
    Ti = max(fin_end) if (pose == 'cheer' and fin_end) else 0.0   # cheer: màn mở đầu chạy một lần rồi mới lặp
    m = frame_count(L, fps)
    step = L / m
    f0 = math.ceil(Ti / step - 1e-9) if Ti else 0
    plan = []
    for x in info:
        if x[2] == 'Infinity' and x[0] == 'CSSAnimation':
            mode, nd, _ = plan_animation(x[1], L)
            plan.append([mode, nd, 0.0])  # [chế độ, thời lượng, mốc đứng yên]
        else:
            plan.append(['giu', x[1], 0.0])
    # mốc đứng yên của hoạt ảnh quá chậm: cố định ở đầu đoạn lặp
    t_loop0 = (0.0 if pose == 'cheer' else 2000.0) + f0 * step
    for p in plan:
        p[2] = t_loop0
    return plan, L, f0, m, step, fps


def render_frames(pg, plan, count, step, t_base):
    from PIL import Image
    frames = []
    for i in range(count):
        pg.evaluate(JS_SET, [plan, t_base + i * step])
        frames.append(Image.open(io.BytesIO(pg.screenshot(omit_background=True))).convert('RGBA'))
    return frames


def mean_diff(a, b):
    from PIL import ImageChops
    d = ImageChops.difference(a, b)
    # độ lệch có trọng số theo độ phủ: điểm trong suốt cả hai bên không tính
    n = 0
    s = 0
    ax = a.getchannel('A').tobytes()
    bx = b.getchannel('A').tobytes()
    raw = d.tobytes()
    cover = sum(1 for i in range(len(ax)) if ax[i] or bx[i]) or 1
    s = sum(raw)
    return s / (4.0 * cover)


def alpha_bbox(frames):
    box = None
    for f in frames:
        bb = f.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
        if bb:
            box = bb if box is None else (min(box[0], bb[0]), min(box[1], bb[1]), max(box[2], bb[2]), max(box[3], bb[3]))
    return box


def tim_chromium():
    """Tìm Chromium có sẵn khi bản Playwright mặc định không có (vd. máy chỉ có một bản Chromium khác bản)."""
    import glob
    gocs = [os.environ.get('PLAYWRIGHT_BROWSERS_PATH', ''), os.path.expanduser('~/.cache/ms-playwright'),
            os.path.expandvars(r'%LOCALAPPDATA%\ms-playwright'), os.path.expanduser('~/Library/Caches/ms-playwright')]
    cands = []
    for g in [x for x in gocs if x and os.path.isdir(x)]:
        for pat in ('chromium-*/chrome-linux*/chrome', 'chromium/chrome-linux*/chrome', 'chromium-*/chrome-win*/chrome.exe',
                    'chromium-*/chrome-mac*/Chromium.app/Contents/MacOS/Chromium'):
            cands += sorted(glob.glob(os.path.join(g, pat)))
    return cands[-1] if cands else ''


def build_con(pw_browser, ma, tunes, px, out_dir, only_poses):
    from PIL import Image
    svg, css = load_con(ma)
    tune, bpm = tunes[ma]
    b = 60.0 / bpm
    b_ms = b * 1000.0
    big = px * 3
    pg = pw_browser.new_page(viewport={'width': big, 'height': big})
    # Lượt 1: hộp bao của mọi khung ở cỡ gốc, hình đặt giữa tờ giấy rộng gấp ba để thấy phần vượt khung
    pg.set_content(page_html(svg, css, b, px, px, px, big))
    boxes = []
    plans = {}
    for pose in POSES:
        info = set_pose(pg, pose)
        plan, L, f0, m, step, fps = pose_plan(pose, info, b_ms)
        plans[pose] = (plan, L, f0, m, step, fps)
        t_base = 0.0 if pose == 'cheer' else 2000.0
        total = f0 + m
        k = min(total, 90)
        probe = render_frames(pg, plan, k, total * step / k, t_base)
        bb = alpha_bbox(probe)
        if bb:
            boxes.append(bb)
    ub = (min(x[0] for x in boxes), min(x[1] for x in boxes), max(x[2] for x in boxes), max(x[3] for x in boxes))
    # hình sau thu nhỏ phải nằm trong [MARGIN, px - MARGIN]; mặc định giữ nguyên cỡ gốc, đặt như cũ
    rel = (ub[0] - px, ub[1] - px, ub[2] - px, ub[3] - px)   # so với góc trên trái của hộp hình
    scale, ox, oy = 1.0, 0.0, 0.0
    if rel[0] < MARGIN or rel[1] < MARGIN or rel[2] > px - MARGIN or rel[3] > px - MARGIN:
        w, h = rel[2] - rel[0], rel[3] - rel[1]
        scale = min(1.0, (px - 2 * MARGIN) / max(w, h))
        ccx, ccy = (rel[0] + rel[2]) / 2.0, (rel[1] + rel[3]) / 2.0
        # tâm hộp bao sau thu nhỏ quanh tâm hộp hình (px/2, px/2) rồi dời về giữa khung
        ox = px / 2.0 - (px / 2.0 + (ccx - px / 2.0) * scale)
        oy = px / 2.0 - (px / 2.0 + (ccy - px / 2.0) * scale)
    pg.close()
    size = px * scale
    left = (px - size) / 2.0 + ox
    top = (px - size) / 2.0 + oy
    pg = pw_browser.new_page(viewport={'width': px, 'height': px})
    pg.set_content(page_html(svg, css, b, size, left, top, px))
    meta = {'nhac': tune, 'bpm': bpm, 'b': round(b, 4), 'ti_le': round(scale, 4), 'dang': {}}
    total = 0
    for pose in POSES:
        if only_poses and pose not in only_poses:
            continue
        info = set_pose(pg, pose)
        plan, L, f0, m, step, fps = pose_plan(pose, info, b_ms)
        t_base = 0.0 if pose == 'cheer' else 2000.0
        frames = render_frames(pg, plan, f0 + m, step, t_base)
        nxt = render_frames(pg, plan, 1, step, t_base + (f0 + m) * step)[0]   # khung "kế tiếp" phải trùng khung f0
        khep = mean_diff(nxt, frames[f0])
        rows = math.ceil(len(frames) / COLS)
        sheet = Image.new('RGBA', (COLS * px, rows * px), (0, 0, 0, 0))
        for i, f in enumerate(frames):
            sheet.paste(f, ((i % COLS) * px, (i // COLS) * px))
        q = sheet.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        name = f'{ma}-{pose}.png'
        path = os.path.join(out_dir, name)
        q.save(path, optimize=True)
        size_b = os.path.getsize(path)
        total += size_b
        meta['dang'][pose] = {
            'tep': name, 'n': len(frames), 'vong': round(L, 2), 'tu': f0, 'lap': True,
            'fps': round(m / (L / 1000.0), 2), 'khep': round(khep, 3), 'byte': size_b,
        }
        print(f'  {ma}-{pose}: {len(frames)} khung (lặp từ {f0}, vòng {L:.0f} ms), khép {khep:.2f}, {size_b // 1024} KB', flush=True)
    pg.close()
    return meta, total


def check(out_dir, goc=ROOT, only=None):
    path = os.path.join(out_dir, 'khung.json')
    j = json.load(open(path, encoding='utf8'))
    errs = []
    total = 0
    for ma in (only or [c['ma'] for c in read_ds(goc)['con']]):
        c = (j.get('con') or {}).get(ma)
        if not c:
            errs.append(f'thiếu con {ma}')
            continue
        for pose in POSES:
            d = (c.get('dang') or {}).get(pose)
            if not d:
                errs.append(f'thiếu {ma}-{pose}')
                continue
            f = os.path.join(out_dir, d['tep'])
            if not os.path.isfile(f):
                errs.append(f'thiếu tệp {d["tep"]}')
                continue
            total += os.path.getsize(f)
            if d['khep'] > KHEP_MAX:
                errs.append(f'{ma}-{pose} khép {d["khep"]} > {KHEP_MAX}')
    if len(j.get('nhac') or {}) < len(read_ds(goc)['nhac']):
        errs.append('thiếu bảng nhạc (bpm, giay) trong khung.json')
    if total > MAX_TOTAL_BYTES:
        errs.append(f'tổng {total} byte > {MAX_TOTAL_BYTES}')
    print(f'tổng {total / 1048576:.2f} MB, {len(errs)} lỗi')
    for e in errs:
        print('LOI', e)
    return 1 if errs else 0


def main():
    for luong in (sys.stdout, sys.stderr):   # Windows: ống mặc định cp1252, không in được chữ Việt
        luong.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--con', default='')
    ap.add_argument('--dang', default='')
    ap.add_argument('--px', type=int, default=240)
    ap.add_argument('--goc', default=ROOT)
    ap.add_argument('--ra', default='')
    ap.add_argument('--chromium', default=os.environ.get('NHIP_CHROMIUM', ''))
    ap.add_argument('--kiem', action='store_true')
    a = ap.parse_args()
    goc = os.path.abspath(a.goc)
    set_root(goc)
    a.ra = a.ra or OUT_DIR
    if a.kiem:
        return check(a.ra, goc, [c for c in a.con.split(',') if c] or None)
    from playwright.sync_api import sync_playwright
    os.makedirs(a.ra, exist_ok=True)
    tunes, nhac = read_tunes(goc)
    cons = [c for c in a.con.split(',') if c] or MASCOTS
    only = [d for d in a.dang.split(',') if d]
    jpath = os.path.join(a.ra, 'khung.json')
    j = json.load(open(jpath, encoding='utf8')) if os.path.isfile(jpath) else {}
    j.update({'v': 1, 'px': a.px, 'cols': COLS, 'con': j.get('con', {})})
    with sync_playwright() as p:
        kw = {'args': ['--no-sandbox']}
        if a.chromium:
            kw['executable_path'] = a.chromium
        try:
            br = p.chromium.launch(**kw)
        except Exception:
            alt = tim_chromium()
            if not alt or kw.get('executable_path'):
                raise
            kw['executable_path'] = alt
            br = p.chromium.launch(**kw)
        for ma in cons:
            print(ma, flush=True)
            meta, _ = build_con(br, ma, tunes, a.px, a.ra, only)
            old = j['con'].get(ma, {'dang': {}})
            old.update({k: v for k, v in meta.items() if k != 'dang'})
            old['dang'] = {**old.get('dang', {}), **meta['dang']}
            j['con'][ma] = old
        br.close()
    j['fps'] = {k: FPS[k] for k in POSES}
    j['nhac'] = nhac
    with open(jpath, 'w', encoding='utf8') as f:
        json.dump(j, f, ensure_ascii=False, indent=1)
        f.write('\n')
    return check(a.ra, goc, cons if a.con else None)


if __name__ == '__main__':
    sys.exit(main())
