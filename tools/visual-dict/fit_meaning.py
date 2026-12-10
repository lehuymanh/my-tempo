"""Căn meaningBbox theo dòng mực thật (sửa trực tiếp stage-NN.json; nên sao lưu trước).
  --mode korean : trang có nghĩa Hàn in TRONG ô từ. Dòng mực bị phủ >= 35% chiều cao -> nới phủ trọn dòng;
                  dòng chỉ bị chạm mép (chân chữ Anh/IPA) -> đẩy mép ra, không che phiên âm.
  --mode avoid  : trang KHÔNG in nghĩa trong ô (vd. Stage 01): đặt meaningBbox vào dải trắng dưới dòng mực cuối
                  của ô; ô chật thì cho lấn xuống viền ô nếu vùng đó không có mực.
KHÔNG dùng 'avoid' cho ô có nghĩa Hàn (nó sẽ kéo dải nghĩa xuống dưới chữ Hàn).
Dùng: python -I fit_meaning.py --stage 2 --mode korean [--pages 39-58] [--overrides o.json] [--dry] [--root ...]
overrides.json: [{"page": 36, "word": "beam", "nth": 0, "bbox": [...], "meaningBbox": [...]}] (áp tay, bỏ qua tự động)."""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, flag, opt, page_img, stage_file

root = find_root(opt('--root')); fn = stage_file(root, opt('--stage')); mode = opt('--mode', 'korean')
pr = None
if opt('--pages'):
    a, b = opt('--pages').split('-'); pr = range(int(a), int(b) + 1)
ov = {(o['page'], o['word'], o.get('nth', 0)): o for o in json.load(open(opt('--overrides'), encoding='utf-8'))} if opt('--overrides') else {}
st = json.load(open(fn, encoding='utf-8'))


def bands(prof, thr=2, gap=2):
    out, start, last = [], None, None
    for i, v in enumerate(prof):
        if v >= thr:
            if start is None: start = i
            last = i
        elif start is not None and i - last > gap:
            out.append((start, last)); start = None
    if start is not None: out.append((start, last))
    return out


changed, tight = [], []
for p in st['pages']:
    if p['kind'] != 'content' or (pr and p['page'] not in pr): continue
    a = np.asarray(page_img(root, p['page'])); H, W = a.shape
    seen = {}
    for w in p['words']:
        k = seen.get(w['word'], 0); seen[w['word']] = k + 1
        o = ov.get((p['page'], w['word'], k))
        if o:
            if o.get('bbox'): w['bbox'] = o['bbox']
            if o.get('meaningBbox'): w['meaningBbox'] = o['meaningBbox']
            changed.append((p['page'], w['word'], 'tay')); continue
        b = w['bbox']; mb = w.get('meaningBbox')
        if not mb: continue
        x0, x1 = int(mb[0] * W) + 3, int((mb[0] + mb[2]) * W) - 3
        y0, y1 = int(mb[1] * H), int((mb[1] + mb[3]) * H)
        if mode == 'korean':
            lo = max(int(b[1] * H) + 2, y0 - 40); hi = min(int((b[1] + b[3]) * H) + 6, H - 1, y1 + 40)
            nt, nb = y0, y1
            for s, e in bands((a[lo:hi, x0:x1] < 115).sum(axis=1)):
                s += lo; e += lo
                ov_ = max(0, min(e, y1) - max(s, y0) + 1)
                if ov_ == 0: continue
                if ov_ / (e - s + 1) >= 0.35:
                    nt = min(nt, s - 2); nb = max(nb, e + 2)
                else:
                    if s < y0 <= e: nt = max(nt, e + 2)
                    if s <= y1 < e: nb = min(nb, s - 2)
            if nb - nt < 8 or (nt, nb) == (y0, y1): continue
            w['meaningBbox'] = [mb[0], round(nt / H, 4), mb[2], round((nb - nt) / H, 4)]
            changed.append((p['page'], w['word'], f'{mb[1]:.3f}->{nt / H:.3f}'))
        else:
            by0, by1 = int(b[1] * H) + 4, int((b[1] + b[3]) * H) - 5
            if (a[y0:y1, x0:x1] < 115).sum() <= 6: continue
            rows = np.nonzero((a[by0:by1, x0:x1] < 115).sum(axis=1) >= 2)[0]
            if not len(rows): continue
            top = by0 + int(rows.max()) + 3; bot = by1
            if bot - top < 14:
                h = int(0.0125 * H)
                if (a[top:top + h, x0:x1] < 115).sum() > 6:
                    tight.append((p['page'], w['word'])); continue
            else:
                h = min(bot - top, int(0.018 * H))
            w['meaningBbox'] = [mb[0], round(top / H, 4), mb[2], round(h / H, 4)]
            changed.append((p['page'], w['word'], f'{mb[1]:.3f}->{top / H:.3f}'))
print(f'đã đổi {len(changed)} · ô chật cần xem tay {len(tight)}')
for t in tight: print('  chật:', t)
if not flag('--dry'):
    json.dump(st, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, indent=1); print('->', fn)
