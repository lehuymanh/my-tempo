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
| `maskcrops.py` | che chữ dính trong tranh cắt bằng nền giấy | `data/crop-masks.json` → ghi đè `crops/*.webp`; **chạy lại sau mỗi lần render** |
| `BRIEF-template.md` | brief giao agent dựng từng unit (khuôn JSON, quy tắc, bài học) | — |

## Quy trình dựng một stage (vd. Stage 04)

1. **Chỉ tiêu:** `counters.py --pages <chẵn đầu>-<chẵn cuối>` → đọc số cộng dồn; trừ số cuối stage trước → số từ mỗi unit. Đọc trang bìa (mục lục unit) và trang kiểm tra.
2. **Dò:** `node tools/visual-dict.mjs detect --pages a-b --debug-dir grid --json-out detect.json` (thanh hồng, huy hiệu, băng unit, ô đếm) và `detect_boxes.py --pages a-b --out bx` (ô từ).
3. **Soạn từng unit** → `units/uNNN.json` (mảng 2 trang) theo `BRIEF-template.md` (giao agent: mỗi agent 2–3 unit, thư mục phụ riêng). Mỗi unit: `preview.py` → mở ảnh soát → `validate.py` 0 lỗi.
4. **Bìa + kiểm tra:** chép `tai-lieu/visual-toeic/work/extra_data_s03.py` (dữ liệu từ sách, ngoài git) thành `extra_data_sNN.py` cùng chỗ, sửa danh sách unit, 40 từ (pos theo dấu 명/동/형), Y0/STEP đo trên ảnh → `build_extra.py`.
5. **Gộp:** `merge.py --stage N …` → `validate.py data/stage-NN.json --stage N --targets …`.
6. **Căn meaningBbox:** trang có nghĩa Hàn in trong ô → `fit_meaning.py --mode korean --pages …`; trang không có → `--mode avoid --pages …`. Sao lưu stage JSON trước; soát bằng `review_sheet.py --diff <bản-sao-lưu>` và `--edges`; ô sai đặt tay qua `--overrides`.
7. **Render:** `node tools/visual-dict.mjs render --stage N` → `node tools/visual-dict.mjs status` (số trang Việt hoá tăng đúng số trang stage). Nếu stage có mục trong `crop-masks.json`: chạy `maskcrops.py`.
8. **Soát cuối:** `contact_sheet.py --stage N` (tranh không dính chữ Hàn); mở app `node tools/server.mjs --port 5187 --data .tmp/du-lieu-vd`, trang `#/visual-dict?stage=N`: xem vài trang ở chế độ Bản Việt hoá (ô nghĩa phủ chữ Hàn, không che phiên âm) và khung chi tiết từ có tranh.

## Quy tắc đã chốt

- **Đếm:** số từ đầu mục = số phần của `word` tách bằng "/" (`validate.py` cột "tách /"). Sách không nhất quán với từ có ngoặc `(x)`/`[x]` và cặp "/" nên đôi unit lệch ±1–3; giữ đúng chữ in, ghi lý do, không thêm/bớt mục cho khớp. Không tính cụm sau ▶, khung 연어/어휘강화, dòng ※.
- `aliases` là khoá tìm kiếm (biến thể, chữ in sai của sách như "amubulance"), không dùng để đếm.
- **meaningBbox:** app vẽ ô nghĩa nền đặc đúng vùng này. Phải phủ trọn nghĩa Hàn in trong ô và **không che từ/IPA** (phiên âm để nguyên).
- **Crop** cắt từ ảnh gốc: không chứa chữ Hàn; ô từ nằm giữa cảnh thì che bằng `crop-masks.json` + `maskcrops.py`.
## Stage chỉ có danh sách từ (Stage 04–10, không bbox, không Việt hoá trên tranh)

Không cần Python, không dựng ảnh: phiên âm từng trang thành tệp lô `pAAA-BBB.json` (khuôn trong `.tmp/sach-words/HUONG-DAN-CHEP.md`), rồi:

1. `node tools/visual-dict.mjs words-merge --in <thư-mục-lô> --dry-run`: kiểm (từ bắt buộc, pos, nghĩa, ví dụ, IPA trong dấu /…/, chữ Hàn, NFC, trang trùng/thiếu, mục `uncertain`). Lỗi thì thoát mã 2.
2. Bỏ `--dry-run` để ghi `data/stage-NN.json` (stage điền từ trang bìa đứng trước). Stage đã có thì từ chối, `--force` mới thay; stage dựng tay có bbox (01–03) không bao giờ bị ghi đè.
3. `node tools/visual-dict.mjs catalog`: dựng lại `catalog.js` từ mọi `data/stage-*.json` bằng Node (`--root`, `--out` tuỳ chọn; kết quả giống bước cuối của `render`, trừ `generatedAt`). Đối chiếu với bản Python: đặt `VD_PARITY_ROOT=<thư-mục-visual-toeic>` rồi chạy `node --test tools/tests/visual-dict-words.test.mjs`.

Trang chỉ có từ hiện ảnh gốc (`pages/`), không lớp bấm; danh sách từ nằm ở cột bên cạnh.
