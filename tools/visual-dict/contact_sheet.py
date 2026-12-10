"""Ghép bảng tranh cắt của một stage (đọc stage-NN.json + crops/*.webp đã render).
Dùng: python -I contact_sheet.py --stage 3 --out <tiền-tố>   ->  <tiền-tố>_1.png … (48 tranh mỗi bảng)"""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, opt, stage_file

root = find_root(opt('--root')); st = json.load(open(stage_file(root, opt('--stage')), encoding='utf-8'))
items = [(p['page'], c) for p in st['pages'] for c in p['crops']]
CW, CH, CAP, COLS, PER = 230, 190, 44, 6, 48
font = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 13); fontb = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 13)
out = opt('--out', 'contact')
for s in range(math.ceil(len(items) / PER)):
    chunk = items[s * PER:(s + 1) * PER]; rows = math.ceil(len(chunk) / COLS)
    sheet = Image.new('RGB', (COLS * CW, rows * (CH + CAP)), 'white'); d = ImageDraw.Draw(sheet)
    for i, (pg, c) in enumerate(chunk):
        x0, y0 = (i % COLS) * CW, (i // COLS) * (CH + CAP)
        fp = root / 'crops' / f'{c["id"]}.webp'
        if fp.exists():
            im = Image.open(fp).convert('RGB'); im.thumbnail((CW - 10, CH - 10))
            sheet.paste(im, (x0 + (CW - im.width) // 2, y0 + (CH - im.height) // 2))
        else:
            d.text((x0 + 10, y0 + 80), 'THIẾU ẢNH (chưa render?)', fill=(200, 0, 0), font=fontb)
        d.rectangle([x0 + 2, y0 + 2, x0 + CW - 3, y0 + CH + CAP - 3], outline=(210, 210, 210))
        d.text((x0 + 6, y0 + CH), f'p{pg} · {c["id"].split("_", 2)[-1]}', fill=(30, 80, 200), font=fontb)
        cap = c['caption'] if len(c['caption']) <= 34 else c['caption'][:33] + '…'
        d.text((x0 + 6, y0 + CH + 18), cap, fill=(40, 40, 40), font=font)
    sheet.save(f'{out}_{s + 1}.png'); print('->', f'{out}_{s + 1}.png', len(chunk))
print('tổng crop:', len(items))
