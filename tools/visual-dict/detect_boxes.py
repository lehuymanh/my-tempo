"""Dò ô từ (vùng trắng kín bao bởi viền xám) để lấy bbox chính xác.
Dùng: python -I detect_boxes.py --pages 61-82 --out <thư-mục> [--root <tai-lieu/visual-toeic>]
Ra: <out>/bNNN.png (trang + lưới 0.05/0.1 + ô xanh đánh số) và <out>/bNNN.json ([{n, bbox, fill}]).
Bắt ~70–80% ô; ô bị chữ watermark chéo cắt ngang sẽ sót, đôi khi bắt nhầm mảng trắng trong tranh — luôn đối chiếu ảnh."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, opt


def components(mask):
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32); comps = []; k = 0
    ys, xs = np.nonzero(mask)
    for y0, x0 in zip(ys, xs):
        if lab[y0, x0]: continue
        k += 1; st = [(y0, x0)]; lab[y0, x0] = k
        mnx = mxx = x0; mny = mxy = y0; cnt = 0
        while st:
            y, x = st.pop(); cnt += 1
            mnx = min(mnx, x); mxx = max(mxx, x); mny = min(mny, y); mxy = max(mxy, y)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                yy, xx = y + dy, x + dx
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = k; st.append((yy, xx))
        comps.append((mnx, mny, mxx - mnx + 1, mxy - mny + 1, cnt))
    return comps


def detect(im, thr=251):
    W, H = im.size; s = 2
    a = np.asarray(im.resize((W // s, H // s), Image.Resampling.BOX)).astype(int)
    boxes = []
    for x, y, w, h, c in components(a.min(axis=2) >= thr):
        X, Y, Wd, Hd = x * s, y * s, w * s, h * s
        if Wd < 50 or Hd < 30 or (Wd > W * 0.8 and Hd > H * 0.5): continue
        fill = c / (w * h)
        if fill < 0.55: continue
        boxes.append([X - 5, Y - 5, Wd + 10, Hd + 10, round(fill, 2)])   # nới ra viền ngoài
    boxes.sort(key=lambda t: (t[1] // 25, t[0]))
    return boxes


def draw(im, boxes, out):
    W, H = im.size; vis = im.copy(); d = ImageDraw.Draw(vis)
    f = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 20); fg = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 14)
    for i in range(1, 20):
        gx, gy = int(W * i / 20), int(H * i / 20)
        col = (150, 190, 235) if i % 2 == 0 else (215, 230, 245)
        d.line([(gx, 0), (gx, H)], fill=col); d.line([(0, gy), (W, gy)], fill=col)
        if i % 2 == 0:
            d.text((gx + 2, 2), f'{i / 20:.1f}', fill=(20, 60, 160), font=fg); d.text((2, gy + 2), f'{i / 20:.1f}', fill=(20, 60, 160), font=fg)
    for i, b in enumerate(boxes, 1):
        x, y, w, h = b[:4]
        d.rectangle([x, y, x + w, y + h], outline=(0, 160, 60), width=2)
        d.rectangle([x, y, x + 26, y + 20], fill=(0, 160, 60)); d.text((x + 3, y - 1), str(i), fill=(255, 255, 255), font=f)
    vis.save(out)


if __name__ == '__main__':
    root = find_root(opt('--root')); out = Path(opt('--out', 'bx')); out.mkdir(parents=True, exist_ok=True)
    a, b = opt('--pages').split('-')
    for pno in range(int(a), int(b) + 1):
        im = Image.open(root / 'pages' / f'p{pno:03d}.webp').convert('RGB'); W, H = im.size
        boxes = detect(im)
        draw(im, boxes, out / f'b{pno:03d}.png')
        js = [{'n': i, 'bbox': [round(b[0] / W, 4), round(b[1] / H, 4), round(b[2] / W, 4), round(b[3] / H, 4)], 'fill': b[4]} for i, b in enumerate(boxes, 1)]
        json.dump(js, open(out / f'b{pno:03d}.json', 'w'))
        print(f'p{pno}: {len(js)} ô')
