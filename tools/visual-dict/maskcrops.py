"""Che chữ dính trong tranh cắt bằng nền giấy lấy mẫu — chạy SAU `node tools/visual-dict.mjs render`
(render ghi đè crops/*.webp từ ảnh gốc, nên phải chạy lại bước này sau mỗi lần render).
Đầu vào: tai-lieu/visual-toeic/data/crop-masks.json = {"<cropId>": [[x, y, w, h], ...]} (toạ độ 0–1 theo TRANG).
Dùng: python -I maskcrops.py [--root E:/ocar/tai-lieu/visual-toeic] [--preview <thư-mục>]"""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.stdout.reconfigure(encoding='utf-8')
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root

root = str(find_root(sys.argv[sys.argv.index('--root') + 1] if '--root' in sys.argv else None))
prev = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
masks = json.load(open(f'{root}/data/crop-masks.json', encoding='utf-8'))
crops = {}
for fn in glob.glob(f'{root}/data/stage-*.json'):
    for p in json.load(open(fn, encoding='utf-8'))['pages']:
        for c in p['crops']:
            crops[c['id']] = (p['page'], c['bbox'])
for cid, rects in masks.items():
    if cid.startswith('_'): continue
    if cid not in crops: print('bỏ qua (không có crop):', cid); continue
    pg, (cx, cy, cw, ch) = crops[cid]
    W, H = Image.open(f'{root}/pages/p{pg:03d}.webp').size
    X0, Y0 = int(round(cx * W)), int(round(cy * H))
    path = f'{root}/crops/{cid}.webp'
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(int)
    light = a[(a.min(axis=2) > 225)]
    paper = tuple(int(v) for v in np.median(light, axis=0)) if len(light) else (252, 252, 252)
    d = ImageDraw.Draw(im)
    for (x, y, w, h) in rects:
        d.rectangle([int(x * W) - X0, int(y * H) - Y0, int((x + w) * W) - X0, int((y + h) * H) - Y0], fill=paper)
    im.save(path, 'WEBP', quality=85, method=4)
    if prev: im.save(os.path.join(prev, f'{cid}.png'))
    print('đã che', cid, len(rects), 'vùng, màu giấy', paper)
