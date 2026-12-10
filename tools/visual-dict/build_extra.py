"""Sinh u_div.json (trang bìa/mục lục Stage) và u_test.json (trang kiểm tra 40 từ) từ một tệp dữ liệu Python.
Dùng: python -I build_extra.py --data extra_data_s03.py --units <thư-mục-units>
Tệp dữ liệu khai báo STAGE, DIV_PAGE, TEST_PAGE, UNITS, TOC_BBOX, Y0, STEP, Q, IPA (mẫu: tai-lieu/visual-toeic/work/extra_data_s03.py, ngoài git).
Y0/STEP: tâm dòng 1 và bước dòng của bảng 40 từ (đo trên ảnh; Stage 02: 0.2914/0.0286, Stage 03: 0.2902/0.02857)."""
import json
import os
import sys

sys.stdout.reconfigure(encoding='utf-8')
import importlib.util


def _opt(n, d=None):
    return sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d
_spec = importlib.util.spec_from_file_location('extra_data', _opt('--data'))
_m = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_m)
STAGE, DIV_PAGE, TEST_PAGE, UNITS, TOC_BBOX, Y0, STEP, Q, IPA = (getattr(_m, k) for k in ('STAGE', 'DIV_PAGE', 'TEST_PAGE', 'UNITS', 'TOC_BBOX', 'Y0', 'STEP', 'Q', 'IPA'))
UD = _opt('--units', 'units'); os.makedirs(UD, exist_ok=True)

toc = "\n".join(f"{c} · {t}" for c, t in UNITS) + "\nBài kiểm tra xác nhận"
div = [{"page": DIV_PAGE, "bookPage": DIV_PAGE - 1, "unit": "", "unitTitle": f"Mục lục Stage {STAGE:02d}", "kind": "divider",
        "sections": [], "patches": [{"bbox": TOC_BBOX, "text": toc, "style": "toc", "align": "left", "multiline": True, "maxSize": 24}],
        "crops": [], "words": []}]
patches = [
    {"bbox": [0.36, 0.122, 0.3, 0.046], "text": "Bài kiểm tra xác nhận", "style": "unit", "bg": "white", "fg": [215, 74, 92], "bold": True, "align": "center"},
    {"bbox": [0.075, 0.198, 0.42, 0.024], "text": f"Hãy nhớ nghĩa tiếng Việt của 40 từ trọng tâm Stage {STAGE:02d}:", "style": "sentence", "bg": "white"},
    {"bbox": [0.11, 0.243, 0.065, 0.022], "text": "Từ vựng", "style": "note", "bg": "white", "bold": True},
    {"bbox": [0.285, 0.243, 0.085, 0.022], "text": "Từ loại", "style": "note", "bg": "white", "bold": True},
    {"bbox": [0.532, 0.243, 0.065, 0.022], "text": "Từ vựng", "style": "note", "bg": "white", "bold": True},
    {"bbox": [0.708, 0.243, 0.085, 0.022], "text": "Từ loại", "style": "note", "bg": "white", "bold": True},
    {"bbox": [0.55, 0.878, 0.335, 0.021], "text": "Bấm từng dòng hoặc bật Hiện nghĩa để tự kiểm tra", "style": "note", "bg": "white", "align": "right"},
]
words = []
for i, (w, pos, vi, mark, ex, exvi) in enumerate(Q):
    col, row = divmod(i, 20)
    yc = Y0 + row * STEP
    if col == 0:
        bbox = [0.075, round(yc - 0.0125, 4), 0.41, 0.025]; mb = [0.345, round(yc - 0.0095, 4), 0.105, 0.019]; mx = 0.282
    else:
        bbox = [0.497, round(yc - 0.0125, 4), 0.395, 0.025]; mb = [0.768, round(yc - 0.0095, 4), 0.105, 0.019]; mx = 0.706
    if mark:
        patches.append({"bbox": [mx, round(yc - 0.0095, 4), 0.036, 0.017], "text": mark, "style": "note", "bg": "white", "align": "center"})
    words.append({"word": w, "ipa": IPA[w], "pos": pos, "vi": vi, "collocation": "", "example": ex,
                  "exampleVi": exvi, "note": "", "bbox": bbox, "meaningBbox": mb, "cropId": ""})
test = [{"page": TEST_PAGE, "bookPage": TEST_PAGE - 1, "unit": "test", "unitTitle": f"Bài kiểm tra Stage {STAGE:02d}", "kind": "quiz",
         "sections": ["Kiểm tra xác nhận"], "patches": patches, "crops": [], "words": words}]
assert len(words) == 40
json.dump(div, open(os.path.join(UD, 'u_div.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(test, open(os.path.join(UD, 'u_test.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ok', len(words), len(patches))
