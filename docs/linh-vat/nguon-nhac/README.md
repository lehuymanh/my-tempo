# Mã dựng nhạc, tiếng và soi hình của linh vật

Mã Python dùng một lần để dựng `assets/linh-vat/nhac/*.mp3` và soi hình trước khi đưa vào `assets/linh-vat/hinh/`; **không** nằm trong bản
cài và không chạy khi dùng Nhịp. Giữ ở đây để dựng lại hoặc sửa giai điệu. Các tệp là bản làm việc của người dựng: đường dẫn trong mã
(`tai-ve/…`, `con/…`, `trang/ra`) là thư mục con cạnh tệp khi chạy, không có sẵn trong kho.

- `phoi.py <bản> ...`: phối một bản nhạc từ mẫu nhạc cụ thật (FluidR3 GM, CC BY 3.0) và tiếng kêu CC0 (BigSoundBank), ra `ra/<bản>.mp3` và
  `ra/<bản>.json` (độ dài vòng lặp, bpm, danh sách nốt), vòng lặp liền.
- `nghe_keu.py`: đọc các tệp `tai-ve/keu/*.ogg` (tiếng kêu tải về), in độ to, nền ồn và các đoạn có tiếng; `phoi.py` dùng hàm `nap`.
- `soi.py <mã> [dáng …]`: kiểm hình `con/<mã>.svg` + `.css` theo luật hình (biến `--b`, `transform-box`…), rồi chụp từng dáng (idle, ring,
  sleep, snooze, cheer, hop, held, land) bằng Chromium để soi.
- `dung.py`: gộp hình, CSS, nhạc thành thư mục thử (`trang/ra`).

Cần: Python 3.12, `av`, `numpy`, `Pillow`, `playwright`; `phoi.py` đọc bộ mẫu nhạc cụ ở `tai-ve/nhac-cu/<tên>-mp3.js` (bản chuyển
`gleitz/midi-js-soundfonts`, tải riêng). Nguồn, giấy phép: `docs/ADR-008-linh-vat.md`.
