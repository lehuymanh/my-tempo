"""Hàm dùng chung cho bộ công cụ dựng Từ điển Hình ảnh (chạy bằng engine/.venv/Scripts/python.exe -I)."""
import json
import os
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
HERE = Path(__file__).resolve().parent


def find_root(arg=None):
    """Thư mục tai-lieu/visual-toeic: lấy từ --root, biến môi trường VD_ROOT, hoặc dò ngược lên từ thư mục script."""
    if arg:
        return Path(arg)
    if os.environ.get('VD_ROOT'):
        return Path(os.environ['VD_ROOT'])
    for p in [HERE, *HERE.parents]:
        cand = p / 'tai-lieu' / 'visual-toeic'
        if (cand / 'pages').is_dir():
            return cand
    raise SystemExit('Không tìm thấy tai-lieu/visual-toeic; truyền --root <đường-dẫn>.')


def opt(name, default=None):
    """Đọc tham số --name value."""
    if name in sys.argv:
        i = sys.argv.index(name)
        return sys.argv[i + 1] if i + 1 < len(sys.argv) else default
    return default


def flag(name):
    return name in sys.argv


def positional():
    """Đối số không bắt đầu bằng -- và không phải giá trị của một --opt."""
    out, skip = [], False
    for a in sys.argv[1:]:
        if skip:
            skip = False; continue
        if a.startswith('--'):
            skip = a not in ('--dry', '--plain', '--write')
            continue
        out.append(a)
    return out


def load_pages(fn):
    d = json.load(open(fn, encoding='utf-8'))
    return d['pages'] if isinstance(d, dict) else d


def stage_file(root, stage):
    return Path(root) / 'data' / f'stage-{int(stage):02d}.json'


def page_img(root, page, mode='L'):
    from PIL import Image
    return Image.open(Path(root) / 'pages' / f'p{int(page):03d}.webp').convert(mode)


def parse_targets(s):
    """'028:50,029:68' -> {'028': 50, '029': 68}"""
    return {k: int(v) for k, v in (x.split(':') for x in s.split(','))} if s else {}


def headword_count(word):
    """Số từ đầu mục theo cách đếm của sách gần nhất: tách mục gộp bằng '/'."""
    import re
    return len([s for s in re.split(r'\s*/\s*', word) if s.strip()])
