"""Xem trước trang Việt hoá + khung bbox từ tệp unit (mảng trang) hoặc stage-NN.json, KHÔNG ghi vào tai-lieu/.
Dùng: python -I preview.py <tệp.json> [...] --out <thư-mục> [--plain] [--root ...]
Ra: <out>/pNNN.png — xanh lá = bbox từ (số thứ tự), đỏ = meaningBbox, xanh dương = crop. --plain: chỉ bản Việt hoá."""
import importlib.util
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, flag, load_pages, opt

root = find_root(opt('--root'))
repo = root.parent.parent
spec = importlib.util.spec_from_file_location('vdr', repo / 'tools' / 'lib' / 'visual-dict-render.py')
vdr = importlib.util.module_from_spec(spec); spec.loader.exec_module(vdr)
out = Path(opt('--out', 'prev')); out.mkdir(parents=True, exist_ok=True)
files = [a for a in sys.argv[1:] if a.endswith('.json')]
f = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 15)
for fn in files:
    for p in load_pages(fn):
        pno = int(p['page'])
        rgb = Image.open(root / 'pages' / f'p{pno:03d}.webp').convert('RGB')
        arr = np.asarray(rgb).copy(); draw = ImageDraw.Draw(rgb)
        for pt in p.get('patches', []): vdr.apply_patch(rgb, arr, draw, pt)
        W, H = rgb.size
        R = lambda b: [b[0] * W, b[1] * H, (b[0] + b[2]) * W, (b[1] + b[3]) * H]
        if not flag('--plain'):
            for c in p.get('crops', []):
                draw.rectangle(R(c['bbox']), outline=(30, 90, 230), width=3)
                draw.text((c['bbox'][0] * W + 4, c['bbox'][1] * H + 2), c['id'].split('_', 2)[-1], fill=(30, 90, 230), font=f)
            for i, w in enumerate(p.get('words', []), 1):
                draw.rectangle(R(w['bbox']), outline=(0, 170, 60), width=2)
                if w.get('meaningBbox'): draw.rectangle(R(w['meaningBbox']), outline=(230, 40, 40), width=1)
                x0, y0 = w['bbox'][0] * W, w['bbox'][1] * H
                draw.rectangle([x0, y0, x0 + 22, y0 + 16], fill=(0, 170, 60)); draw.text((x0 + 2, y0), str(i), fill=(255, 255, 255), font=f)
        rgb.save(out / f'p{pno:03d}.png'); print('->', out / f'p{pno:03d}.png', len(p.get('words', [])), 'từ')
