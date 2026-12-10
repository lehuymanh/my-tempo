"""Gộp các tệp unit (mảng trang) thành tai-lieu/visual-toeic/data/stage-NN.json; tự thêm meaningBbox nếu thiếu.
Dùng: python -I merge.py --stage 3 --units <thư-mục-units> --title "…" --subtitle "…" [--dry] [--root ...]
Thư mục units chứa u_div.json (bìa), uNNN.json (từng unit), u_test.json (kiểm tra)."""
import glob
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vdcommon import find_root, flag, opt, stage_file

root = find_root(opt('--root')); st = int(opt('--stage')); ud = Path(opt('--units', 'units'))
pages = []
for f in sorted(glob.glob(str(ud / 'u*.json'))):
    data = json.load(open(f, encoding='utf-8'))
    pages += data if isinstance(data, list) else data['pages']
pages.sort(key=lambda p: p['page'])
assert len({p['page'] for p in pages}) == len(pages), 'trùng trang'
ORDER = ['word', 'aliases', 'ipa', 'pos', 'vi', 'collocation', 'example', 'exampleVi', 'note', 'bbox', 'meaningBbox', 'cropId']
for p in pages:
    nw = []
    for w in p.get('words', []):
        x, y, bw, bh = w['bbox']
        if not w.get('meaningBbox'):
            w['meaningBbox'] = [round(x + 0.003, 4), round(y + bh - 0.019, 4), round(bw - 0.006, 4), 0.017]
        for k in ('collocation', 'note', 'cropId'): w.setdefault(k, '')
        nw.append({k: w[k] for k in ORDER if k in w} | {k: v for k, v in w.items() if k not in ORDER})
    p['words'] = nw; p['bookPage'] = p['page'] - 1
units = []
for p in pages:
    if p['kind'] == 'divider': units.append({'code': '', 'title': p['unitTitle'], 'pageStart': p['page'], 'pageEnd': p['page']})
seen = {}
for p in pages:
    if p['kind'] == 'content':
        seen.setdefault(p['unit'], [p['unitTitle'], p['page'], p['page']]); seen[p['unit']][2] = p['page']
units += [{'code': c, 'title': t, 'pageStart': a, 'pageEnd': b} for c, (t, a, b) in sorted(seen.items())]
for p in pages:
    if p['kind'] == 'quiz': units.append({'code': 'test', 'title': p['unitTitle'], 'pageStart': p['page'], 'pageEnd': p['page']})
out = {'stage': st, 'title': opt('--title', f'Stage {st:02d}'), 'subtitle': opt('--subtitle', ''), 'units': units, 'pages': pages}
ne = sum(len(p['words']) for p in pages if p['kind'] == 'content')
print(f'{len(pages)} trang, {ne} mục nội dung, {sum(len(p["crops"]) for p in pages)} crop')
if not flag('--dry'):
    fn = stage_file(root, st)
    json.dump(out, open(fn, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('->', fn)
