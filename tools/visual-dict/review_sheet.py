"""Ghép bảng ô từ để soát meaningBbox bằng mắt (viền đỏ = meaningBbox).
  --edges            : chỉ lấy ô có mép meaningBbox cắt ngang nét chữ (nghi che IPA hoặc phủ thiếu chữ Hàn)
  --ink              : chỉ lấy ô có mực nằm trong meaningBbox (thường là chữ Hàn được phủ — hoặc IPA bị che)
  --diff <old.json>  : chỉ lấy ô có meaningBbox khác bản cũ (soát sau fit_meaning)
Dùng: python -I review_sheet.py --stage 2 (--edges|--ink|--diff old.json) --out <tiền-tố> [--pages 27-58]
Ra: <tiền-tố>_1.png, _2.png … (72 ô mỗi bảng)."""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, flag, opt, page_img, stage_file

root = find_root(opt('--root')); st = json.load(open(stage_file(root, opt('--stage')), encoding='utf-8'))
pr = None
if opt('--pages'):
    a, b = opt('--pages').split('-'); pr = range(int(a), int(b) + 1)
old = {}
if opt('--diff'):
    for p in json.load(open(opt('--diff'), encoding='utf-8'))['pages']:
        for i, w in enumerate(p['words']): old[(p['page'], i)] = w.get('meaningBbox')
items = []
for p in st['pages']:
    if p['kind'] != 'content' or (pr and p['page'] not in pr): continue
    a = np.asarray(page_img(root, p['page'])); H, W = a.shape
    for i, w in enumerate(p['words']):
        mb = w.get('meaningBbox')
        if not mb: continue
        x0, x1 = int(mb[0] * W) + 3, int((mb[0] + mb[2]) * W) - 3
        y0, y1 = int(mb[1] * H), int((mb[1] + mb[3]) * H)
        if flag('--edges'):
            e = (a[y0 - 3:y0 + 2, x0:x1] < 110).sum() + (a[y1 - 2:y1 + 3, x0:x1] < 110).sum()
            if e <= 6: continue
        if flag('--ink') and (a[y0:y1, x0:x1] < 120).sum() <= 25: continue
        if opt('--diff') and old.get((p['page'], i)) == mb: continue
        items.append((p['page'], w))
print(len(items), 'ô')
f = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 12)
CW, CH, COLS, PER = 232, 120, 6, 72
out = opt('--out', 'review')
for s in range(math.ceil(len(items) / PER)):
    ch = items[s * PER:(s + 1) * PER]; rows = math.ceil(len(ch) / COLS)
    sh = Image.new('RGB', (COLS * CW, rows * CH), 'white'); d = ImageDraw.Draw(sh)
    for k, (pg, w) in enumerate(ch):
        im = page_img(root, pg, 'RGB'); W, H = im.size; b = w['bbox']; mb = w['meaningBbox']
        X0, Y0 = int(min(b[0], mb[0]) * W) - 4, int(min(b[1], mb[1]) * H) - 4
        X1, Y1 = int(max(b[0] + b[2], mb[0] + mb[2]) * W) + 4, int(max(b[1] + b[3], mb[1] + mb[3]) * H) + 4
        c = im.crop((X0, Y0, X1, Y1)); dd = ImageDraw.Draw(c)
        dd.rectangle([mb[0] * W - X0, mb[1] * H - Y0, (mb[0] + mb[2]) * W - X0, (mb[1] + mb[3]) * H - Y0], outline=(255, 0, 0), width=1)
        c.thumbnail((CW - 6, CH - 18)); x, y = (k % COLS) * CW, (k // COLS) * CH
        sh.paste(c, (x + 3, y + 15)); d.text((x + 3, y), f'p{pg} {w["word"][:24]}', fill=(0, 0, 200), font=f)
    sh.save(f'{out}_{s + 1}.png'); print('->', f'{out}_{s + 1}.png', len(ch))
