# Bộ công cụ dựng dữ liệu Từ điển Hình ảnh (4800 Visual TOEIC Words)

Công cụ phụ trợ (Python, nằm ở `tools/visual-dict/`) cho `tools/visual-dict.mjs`: soạn `tai-lieu/visual-toeic/data/stage-NN.json` từng stage. Đã dùng cho Stage 01, 02, 03.
Không đọc/ghi `du-lieu/`, không gọi mạng; mọi ảnh và dữ liệu sách nằm trong `tai-lieu/` (ngoài git).

**Chạy:** `engine/.venv/Scripts/python.exe -I <script>.py …` (cần Pillow + numpy có sẵn trong venv). Script tự dò
`tai-lieu/visual-toeic` ngược lên từ thư mục chứa nó; đặt chỗ khác thì thêm `--root <đường-dẫn>` hoặc biến `VD_ROOT`.
Trên Windows dùng `-I`; script đã tự đặt stdout UTF-8.

## Tệp

| Tệp | Việc | Đầu vào → đầu ra |
| --- | --- | --- |
| `vdcommon.py` | hàm chung (tìm root, đọc tham số, đếm từ tách "/") | — |
| `counters.py` | ghép ô đếm cộng dồn ở trang chẵn | `--pages 62-82 --out counters.png` → 1 ảnh; chỉ tiêu unit = hiệu 2 số liên tiếp |
| `detect_boxes.py` | dò ô từ (viền xám) lấy bbox | `--pages 61-82 --out bx` → `bx/bNNN.png` (lưới + ô đánh số), `bx/bNNN.json` |
| `build_extra.py` + `extra_data_sNN.py` | sinh trang bìa/mục lục và trang kiểm tra 40 từ | `--data extra_data_sNN.py --units units` → `units/u_div.json`, `units/u_test.json` |
| `preview.py` | xem trước trang Việt hoá + khung bbox (không ghi tai-lieu) | `units/u028.json … --out prev` → `prev/pNNN.png` |
| `validate.py` | kiểm khuôn, bbox 0–1, chữ Hàn sót, cropId, số đếm/unit | `<json…> --stage 3 --targets 028:50,…` → báo lỗi + bảng lệch |
| `merge.py` | gộp unit → stage JSON, tự thêm meaningBbox thiếu | `--stage 3 --units units --title … --subtitle …` → `data/stage-03.json` |
| `fit_meaning.py` | căn meaningBbox theo dòng mực | `--stage N --mode korean|avoid [--pages a-b] [--overrides o.json] [--dry]` → sửa stage JSON |
| `review_sheet.py` | bảng soát meaningBbox bằng mắt | `--stage N --edges|--ink|--diff old.json --out rv` → `rv_1.png …` |
| `contact_sheet.py` | bảng ghép tranh cắt | `--stage N --out ct` → `ct_1.png …` |
| `maskcrops.py` | che chữ dính trong tranh cắt bằng nền giấy | `data/crop-masks.json` → ghi đè `crops/*.webp`; `render` đã tự che theo tệp này, chỉ cần chạy khi sửa vùng che mà không render lại |
| `BRIEF-template.md` | brief giao agent dựng từng unit (khuôn JSON, quy tắc, bài học) | — |

## Quy trình dựng một stage (vd. Stage 04)

1. **Chỉ tiêu:** `counters.py --pages <chẵn đầu>-<chẵn cuối>` → đọc số cộng dồn; trừ số cuối stage trước → số từ mỗi unit. Đọc trang bìa (mục lục unit) và trang kiểm tra.
2. **Dò:** `node tools/visual-dict.mjs detect --pages a-b --debug-dir grid --json-out detect.json` (thanh hồng, huy hiệu, băng unit, ô đếm) và `detect_boxes.py --pages a-b --out bx` (ô từ).
3. **Soạn từng unit** → `units/uNNN.json` (mảng 2 trang) theo `BRIEF-template.md` (giao agent: mỗi agent 2–3 unit, thư mục phụ riêng). Mỗi unit: `preview.py` → mở ảnh soát → `validate.py` 0 lỗi.
4. **Bìa + kiểm tra:** chép `tai-lieu/visual-toeic/work/extra_data_s03.py` (dữ liệu từ sách, ngoài git) thành `extra_data_sNN.py` cùng chỗ, sửa danh sách unit, 40 từ (pos theo dấu 명/동/형), Y0/STEP đo trên ảnh → `build_extra.py`.
5. **Gộp:** `merge.py --stage N …` → `validate.py data/stage-NN.json --stage N --targets …`.
6. **Căn meaningBbox:** trang có nghĩa Hàn in trong ô → `fit_meaning.py --mode korean --pages …`; trang không có → `--mode avoid --pages …`. Sao lưu stage JSON trước; soát bằng `review_sheet.py --diff <bản-sao-lưu>` và `--edges`; ô sai đặt tay qua `--overrides`.
7. **Render:** `node tools/visual-dict.mjs render --stage N` → `node tools/visual-dict.mjs status` (số trang Việt hoá tăng đúng số trang stage). Vùng che trong `crop-masks.json` được áp ngay lúc cắt tranh.
8. **Soát cuối:** `contact_sheet.py --stage N` (tranh không dính chữ Hàn); mở app `node tools/server.mjs --port 5187 --data .tmp/du-lieu-vd`, trang `#/visual-dict?stage=N`: xem vài trang ở chế độ Bản Việt hoá (ô nghĩa phủ chữ Hàn, không che phiên âm) và khung chi tiết từ có tranh.

## Quy tắc đã chốt

- **Đếm:** số từ đầu mục = số phần của `word` tách bằng "/" (`validate.py` cột "tách /"). Sách không nhất quán với từ có ngoặc `(x)`/`[x]` và cặp "/" nên đôi unit lệch ±1–3; giữ đúng chữ in, ghi lý do, không thêm/bớt mục cho khớp. Không tính cụm sau ▶, khung 연어/어휘강화, dòng ※.
- `aliases` là khoá tìm kiếm (biến thể, chữ in sai của sách như "amubulance"), không dùng để đếm.
- **meaningBbox:** app vẽ ô nghĩa nền đặc đúng vùng này. Phải phủ trọn nghĩa Hàn in trong ô và **không che từ/IPA** (phiên âm để nguyên).
- **Crop** cắt rộng để thấy bối cảnh (lề ~15% mỗi bên, tối thiểu ~22% × 15% trang, trong vùng giấy), nên dính cả ô từ quanh tranh: `render` cắt từ trang đã Việt hoá có in nghĩa Việt (không còn chữ Hàn); chữ dính giữa cảnh thì che bằng `crop-masks.json`.
- **Ô ghi chú** (`style: note`, căn trái) chật vì chữ Việt dài hơn chữ Hàn: `render` giãn mép phải sang phần giấy trống (dừng ở nét mực, tối đa gấp đôi) để giữ cỡ chữ đều với các ô cùng cột; tắt bằng `"grow": false` trong patch.
## Stage chỉ có danh sách từ (Stage 04–10, không bbox, không Việt hoá trên tranh)

Không cần Python, không dựng ảnh: phiên âm từng trang thành tệp lô `pAAA-BBB.json` (khuôn trong `.tmp/sach-words/HUONG-DAN-CHEP.md`), rồi:

1. `node tools/visual-dict.mjs words-merge --in <thư-mục-lô> --dry-run`: kiểm (từ bắt buộc, pos, nghĩa, ví dụ, IPA trong dấu /…/, chữ Hàn, NFC, trang trùng/thiếu, mục `uncertain`). Lỗi thì thoát mã 2.
2. Bỏ `--dry-run` để ghi `data/stage-NN.json` (stage điền từ trang bìa đứng trước). Stage đã có thì từ chối, `--force` mới thay; stage dựng tay có bbox (01–03) không bao giờ bị ghi đè.
3. `node tools/visual-dict.mjs catalog`: dựng lại `catalog.js` từ mọi `data/stage-*.json` bằng Node (`--root`, `--out` tuỳ chọn; kết quả giống bước cuối của `render`, trừ `generatedAt`). Đối chiếu với bản Python: đặt `VD_PARITY_ROOT=<thư-mục-visual-toeic>` rồi chạy `node --test tools/tests/visual-dict-words.test.mjs`.

Trang chỉ có từ hiện ảnh gốc (`pages/`) kèm dòng "chưa Việt hoá trên tranh"; danh sách từ nằm ở cột bên cạnh.

**Khung từ đầu mục (2026-12-17):** 3066/3624 từ đầu mục của Stage 04–10 có `bbox` đo trên ảnh trang (OCR + màu, độ đậm chữ; công cụ `work/oxford-cong-cu/bbox48d.py`, bản trước khi thêm ở `work/sao-luu-2026-12-17/`). Bấm từ thì trang tô sáng chỗ in; thẻ ôn hiện khung quanh chỗ in. Không có `meaningBbox`, nên trang vẫn là trang chỉ có từ (không Việt hoá trên tranh). Từ không đo được thì không bịa khung.

## Gói sách: cả hai sách hoặc từng sách

- `node tools/visual-dict.mjs pack` → một gói chứa mọi Stage (manifest phiên bản 1); nhập thì thay cả thư mục `visual-toeic`.
- `pack --book 4800` / `pack --book oxford` → gói một sách (manifest phiên bản 2, có `book`; chỉ Stage, trang, từ, ảnh của sách đó). Nhập vào máy đã có sách kia: máy chủ chép ảnh của sách kia từ thư mục đang dùng, ghép `catalog.js` (sách trong gói thay phần cùng sách), rồi hoán đổi như cũ; bản cũ vẫn giữ ở `visual-toeic.cu-<ngày-giờ>`. Nhịp bản cũ (chỉ biết phiên bản 1) từ chối gói một sách, không đụng sách đang có.
- Thẻ từ lưu mã mục `vdRefs`; nhập bản sách mới mà mã đó thành từ khác thì ứng dụng bỏ mã cũ, tra theo chữ của thẻ (`entryForCard`). Lịch ôn, thẻ, dữ liệu học không nằm trong gói.

## Sách thứ hai: The Oxford Picture Dictionary (Second Edition)

Bản 2 (2008, sách tiếng Anh; thay bản Anh–Việt 1998 từ 2026-12-17, bản cũ giữ ở `work/oxford-ban-1998/`). Ảnh trang để nguyên, không vẽ lại: nghĩa Việt hiện bằng lớp HTML dưới từng nhãn in (`meaningBbox`), bấm nhãn hay số thì tô sáng (`bbox`, `marks`, `focus`). Nằm chung thư mục `tai-lieu/visual-toeic/` và chung `catalog.js` với 4800; gói riêng bằng `pack --book oxford`.

- **Đánh số:** trang catalog = 1000 + trang in (trang sách 2 → `pages/p1002.webp`), mỗi Phần của sách là một Stage 11–22 ghi `"book": "oxford"` trong `data/stage-NN.json` (bộ dựng catalog Node và Python đều chép trường này sang `catalog.stages[]`). Ứng dụng lấy nhãn theo sách qua `TA.visualDict.bookOf/stageLabel/unitLabel/sourceLine` (Oxford: "Oxford · Phần 1 · …", "Chủ đề 28", tag thẻ `oxford-pd`).
- **Trang ảnh:** `node tools/visual-dict.mjs extract "<oxford-2e>.pdf" --pages 10-249 --page-offset 992 --force` (trang PDF 10 = trang sách 2; 240 trang). Có `--pages`/`--page-offset` thì ghi gộp vào `pages/manifest.json` (thêm `extraSources`), không xoá trang 4800.
- **Chủ đề:** `work/oxford/chu-de.json` (12 Phần, 166 chủ đề theo Mục lục: tên Anh, tên Việt, trang).
- **Khung nhãn, chấm số (bản 2):** công cụ dựng ở `work/oxford-cong-cu/` (OCR nhãn in → `bbox`, ô nghĩa ngay dưới nhãn → `meaningBbox`, dò số trên tranh → `marks`, vùng hình → `focus`). Kết quả 2026-12-17: 4078 từ, 3854 có `bbox`, 3789 có `meaningBbox`, 3213 có `marks` + `focus` (khoảng 79% số trên tranh có chấm; số còn lại chỉ tô sáng nhãn). `oxford-merge` nhận `bbox`, `meaningBbox` dạng `[x, y, w, h]` 0–1.
- **Từ:** chép từng trang thành `work/oxford/trang/bNNN.json` (`no`, `word` đúng như in, `vi` nghĩa tiếng Việt (bản 1998 còn `viSach` nghĩa in trong sách), `pos`, `ipa` giọng Mỹ, `example`/`exampleVi` tự soạn, `section`, `note`). Bỏ khung bài tập cuối trang và chữ không có số/chữ cái. Nghĩa in khác hẳn nghĩa hiện đại thì giữ ở ghi chú "Sách in: …".
- **Gộp:** `node tools/visual-dict/oxford-merge.mjs --dry-run` (kiểm pos, IPA trong /…/, nghĩa, ví dụ, NFC, trang thiếu/trùng; lỗi thì mã 2, không ghi gì) → bỏ `--dry-run` để ghi `data/stage-11…22.json` (đã có thì thêm `--force` để ghi lại; Stage của 4800 không bao giờ bị ghi đè; mỗi từ giữ số trên tranh `no` và id `ox<trang>_<no>`) → `node tools/visual-dict.mjs catalog` → `pack`.
- Phiên âm và câu ví dụ do trợ lý soạn (sách chỉ có phiên âm kiểu riêng ở Phụ lục); nghĩa `vi` là bản hiện đại của nghĩa in trong sách. Ứng dụng ghi câu ví dụ là "Ví dụ do trợ lý soạn" (cả hai sách: câu ví dụ không chép từ sách).

### Trỏ ảnh (v8-3): số trên tranh và vùng hình

Oxford không có ô từ như 4800: số in cạnh hình. Mỗi từ trong bản chép trang có thể thêm (đều tuỳ chọn, thiếu thì ứng dụng hiện như cũ):

```json
{ "no": "3", "word": "…", "marks": [{ "x": 0.4123, "y": 0.2231 }], "focus": { "x": 0.33, "y": 0.15, "w": 0.21, "h": 0.18 } }
```

- `marks`: tâm con số in trên tranh, `x`, `y` chuẩn hoá 0–1 theo ảnh trang (gốc trên trái). Một số in hai chỗ thì hai chấm. Số in ở trang đối diện: thêm `"bookPage": <trang in>` vào chấm đó (chỉ trang liền kề).
- `focus`: khung chữ nhật của hình liên quan (0–1, nằm trọn trong trang, phải chứa ít nhất một chấm của chính từ). Ứng dụng cắt bằng CSS khi hiển thị (ô chi tiết từ, mặt sau thẻ ôn), không bao giờ ghi thành tệp ảnh.
- `oxford-merge` đổi `bookPage` thành `page` (trang catalog = 1000 + trang in) và kiểm khuôn; khuôn và luật nằm ở `tools/lib/oxford-geo.mjs` (ứng dụng làm sạch lại cùng luật khi nạp, mục sai khuôn bị bỏ chứ không văng lỗi).
- **Kiểm:** `node tools/visual-dict/oxford-check.mjs` (đọc Stage đã gộp; `--trang` đọc bản chép, `--strict` coi trang chưa trỏ là lỗi, `--json`): mỗi số có chấm khi trang đã bắt đầu trỏ, không chấm mồ côi (từ không có số), vùng chứa chấm, chấm trùng chỗ (cảnh báo), bảng độ phủ từng trang. Lỗi thì mã 2. Chỉ đọc.
- **Lấy toạ độ:** mở ứng dụng ở `#/visual-dict?page=<trang catalog>&toado=1`, chọn từ trong danh sách, bấm lên tranh để chấm số, giữ Shift và kéo để vẽ vùng; lật sang trang đối diện vẫn giữ từ đích. Bảng bên dưới in toạ độ và đoạn JSON (đã có `bookPage` khi cần) để chép tay vào `work/oxford/trang/bNNN.json`. Công cụ không lưu gì, không ghi vào `du-lieu/` hay `tai-lieu/`.
- Toạ độ là dữ liệu của sách: chỉ nằm trong `tai-lieu/visual-toeic/` trên máy, không đưa vào git, test hay mẫu.
