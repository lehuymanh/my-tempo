"""Ghép ô đếm cộng dồn "여기까지의 표제어 수 N 개" (góc trên phải các trang chẵn) thành 1 ảnh để đọc chỉ tiêu từng unit.
Dùng: python -I counters.py --pages 62-82 --out counters.png   (chỉ tiêu unit = hiệu hai số liên tiếp)"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, opt, page_img

root = find_root(opt('--root')); a, b = opt('--pages').split('-')
tiles = []
for p in range(int(a), int(b) + 1, 2):
    im = page_img(root, p, 'RGB'); W, H = im.size
    c = im.crop((int(W * 0.6), int(H * 0.02), int(W * 0.95), int(H * 0.065)))
    ImageDraw.Draw(c).text((2, 2), str(p), fill=(0, 0, 255)); tiles.append(c)
w, h = tiles[0].size
out = Image.new('RGB', (w * 2, h * ((len(tiles) + 1) // 2)), 'white')
for i, t in enumerate(tiles): out.paste(t, ((i % 2) * w, (i // 2) * h))
out.save(opt('--out', 'counters.png')); print('->', opt('--out', 'counters.png'))
