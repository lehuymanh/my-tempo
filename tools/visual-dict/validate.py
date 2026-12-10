"""Kiểm tra dữ liệu Từ điển Hình ảnh: khuôn, bbox, chữ Hàn sót, số đếm theo unit.
Dùng: python -I validate.py <tệp.json> [...] --stage 3 --targets 028:50,029:68,...
Số đếm in 2 cách: 'tách /' (số phần của word tách bằng '/', cách đếm chuẩn để so với sách) và 'aliases' (tham khảo)."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import headword_count, load_pages, opt, parse_targets

STAGE = int(opt('--stage', '0')); TARGET = parse_targets(opt('--targets', ''))
HANGUL = re.compile(r'[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]')
POS = {'n', 'v', 'adj', 'adv', 'phr', 'prep', 'conj', 'pron', 'int'}


def okb(b, name, errs, where):
    if not (isinstance(b, list) and len(b) == 4 and all(isinstance(v, (int, float)) for v in b)):
        errs.append(f'{where}: {name} sai dạng {b}'); return
    x, y, w, h = b
    if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1 and x + w <= 1.001 and y + h <= 1.001):
        errs.append(f'{where}: {name} ngoài 0-1 {b}')


tot, tota, allerr = {}, {}, 0
for fn in [a for a in sys.argv[1:] if a.endswith('.json')]:
    errs, warn = [], []
    for p in load_pages(fn):
        pg = p.get('page'); W = f'p{pg}'
        for k in ('page', 'bookPage', 'unit', 'unitTitle', 'kind', 'sections', 'patches', 'crops', 'words'):
            if k not in p: errs.append(f'{W}: thiếu {k}')
        if p.get('bookPage') != pg - 1: errs.append(f'{W}: bookPage phải = page-1')
        cids = set()
        for c in p.get('crops', []):
            if STAGE and not re.fullmatch(rf's{STAGE:02d}_p{pg:03d}_[a-z0-9_]+', c.get('id', '')): errs.append(f'{W}: crop id sai {c.get("id")}')
            if c['id'] in cids: errs.append(f'{W}: crop id trùng {c["id"]}')
            cids.add(c['id']); okb(c.get('bbox'), 'crop.bbox', errs, W)
            if not c.get('caption') or HANGUL.search(c['caption']): errs.append(f'{W}: caption crop {c["id"]} trống/còn chữ Hàn')
        for i, pt in enumerate(p.get('patches', [])):
            okb(pt.get('bbox'), 'patch.bbox', errs, f'{W} patch{i}')
            if pt.get('style') not in ('unit', 'pill', 'badge', 'note', 'sentence', 'counter', 'toc', 'meaning'): errs.append(f'{W} patch{i}: style lạ {pt.get("style")}')
            if HANGUL.search(pt.get('text', '')): errs.append(f'{W} patch{i}: còn chữ Hàn: {pt["text"]}')
        n = na = 0
        for i, w in enumerate(p.get('words', []), 1):
            ww = f'{W} w{i} {w.get("word")}'
            for k in ('word', 'ipa', 'pos', 'vi', 'example', 'exampleVi', 'bbox'):
                if not w.get(k): errs.append(f'{ww}: thiếu {k}')
            if w.get('pos') not in POS: errs.append(f'{ww}: pos lạ {w.get("pos")}')
            okb(w.get('bbox'), 'bbox', errs, ww)
            if w.get('meaningBbox') is not None: okb(w['meaningBbox'], 'meaningBbox', errs, ww)
            else: warn.append(f'{ww}: thiếu meaningBbox')
            if w.get('cropId') and w['cropId'] not in cids: errs.append(f'{ww}: cropId không có trên trang: {w["cropId"]}')
            for k in ('vi', 'exampleVi', 'note', 'collocation', 'example'):
                if HANGUL.search(str(w.get(k, ''))): errs.append(f'{ww}: {k} còn chữ Hàn')
            if ' / ' in w.get('word', '') and not w.get('aliases'): warn.append(f'{ww}: có " / " nhưng thiếu aliases')
            ipa = w.get('ipa', '')
            if ipa and not (ipa.startswith('/') and ipa.endswith('/')): warn.append(f'{ww}: ipa nên dạng /.../')
            n += headword_count(w.get('word', '')); na += len(w['aliases']) if w.get('aliases') else 1
        if p.get('kind') == 'content':
            tot[p['unit']] = tot.get(p['unit'], 0) + n; tota[p['unit']] = tota.get(p['unit'], 0) + na
        print(f'{W} unit {p.get("unit")}: {len(p.get("words", []))} mục, {n} từ (tách /), {len(p.get("crops", []))} crop, {len(p.get("patches", []))} patch')
    for e in errs: print('  LỖI', e)
    for e in warn: print('  lưu ý', e)
    allerr += len(errs)
for u in sorted(tot):
    t = TARGET.get(u)
    print(f'Unit {u}: {tot[u]} (tách /) · {tota[u]} (aliases) / sách {t}', 'OK' if tot[u] == t else (f'LỆCH {tot[u] - t:+d}' if t else ''))
if tot:
    print(f'Tổng: {sum(tot.values())} (tách /) · {sum(tota.values())} (aliases) / sách {sum(TARGET.values()) or "?"}')
print('Tổng lỗi:', allerr)
