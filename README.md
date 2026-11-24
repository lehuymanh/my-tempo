# TOEIC Speaking Grader

Ứng dụng luyện thi TOEIC Speaking chạy trên laptop không có GPU. Laptop ghi âm và trích bằng chứng
(transcript, độ trôi chảy, ngữ điệu); Claude chấm theo rubric qua MCP (Claude Desktop) hoặc qua API.
Đặc tả đầy đủ: [docs/SPEC.md](docs/SPEC.md).

> Điểm do app đưa ra là ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS.

## Trạng thái

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| 0 | Khung dự án | xong |
| 1 | Thi và ghi âm | xong; test tự động xanh trên Windows + Chrome, chờ bạn thi thử với mic thật |
| 2 | Pipeline bằng chứng | chưa làm |
| 3 | MCP server | chưa làm |
| 4 | Chế độ API và báo cáo | chưa làm |
| 5 | Tùy chọn | chưa làm |

## Cài đặt và chạy

Cần [uv](https://docs.astral.sh/uv/) (uv tự tải Python 3.12 nếu máy chưa có) và Chrome hoặc Edge.

```bash
uv sync
uv run toeic-app init     # tạo thư mục dữ liệu, cơ sở dữ liệu và chép đề mẫu mock-001
uv run toeic-app serve    # mở http://127.0.0.1:8765 trong trình duyệt
```

Trong app:
1. **Kiểm tra mic** (bắt buộc trước lần thi đầu của mỗi phiên trình duyệt).
2. **Làm bài**: 11 câu chạy liên tục theo đúng thời gian thi thật (SPEC mục 3).
3. **Xem lại**: nghe lại từng câu, thấy cờ "nói quá giờ" nếu có.

Bản ghi nằm ở `<thư mục dữ liệu>/sessions/<mã bài>/audio/`. Nút "Xóa" ở trang chủ xóa cả bản ghi lẫn
dữ liệu trong cơ sở dữ liệu.

### Ghi âm hoạt động thế nào

- Mic chỉ bật trong cửa sổ trả lời; lúc phát đề, đọc câu hỏi hay chuẩn bị, mic bị tắt.
- File chính `q<n>.wav` (16 kHz, mono, 16-bit) dài **đúng** thời gian trả lời, vì app cắt theo số mẫu
  âm thanh chứ không theo đồng hồ JavaScript. Như thi thật, những gì nói sau khi hết giờ không nằm
  trong file chính.
- Sau khi hết giờ, app **ghi thêm 2 giây** vào file riêng `q<n>_tail.wav` (chỉnh bằng
  `[recording] grace_s`). Nếu trong đó có tiếng nói, câu được gắn cờ `overrun` kèm số giây ước
  lượng, để bước chấm biết bạn chưa nói xong. Phần ghi thêm không được chấm. Đây là ước lượng thô
  theo năng lượng âm thanh; Giai đoạn 2 sẽ thay bằng VAD.
- Câu hỏi không có file mp3 thì được đọc bằng giọng en-US có sẵn của Windows (Web Speech API).

## Thư mục đề

Mặc định là `<thư mục dữ liệu>/exams` (đổi bằng `[paths] exams_dir`). Lệnh `toeic-app config show`
in ra đường dẫn thật. Mỗi đề nằm trong một thư mục con:

```
exams/
  mock-001/manifest.json, q3_market.png, ...     # gói đề (SPEC 6.1)
  video-cua-toi/de-03.mp4                         # video đề
  video-cua-toi/de-03.timing.json                 # file mốc, tạo bằng màn hình "Đánh dấu mốc"
```

Kiểm tra đề: `uv run toeic-app validate-test <thư mục đề hoặc file .timing.json>`.

### Gói đề (`manifest.json`)

Theo SPEC 6.1. Schema: `src/toeic_grader/schemas/manifest.schema.json`. Một vài quy ước:
- `annotations.phrase_breaks`: chỗ ngắt nằm **sau từ thứ N** (đếm từ 1) của `reference_text`.
- `document_image`/`document_data` của câu 8–10 chỉ cần ở một câu (thường là câu 8).
- `prep_s`/`resp_s` phải đúng bảng chuẩn. Đề luyện muốn đổi thời gian thì thêm `"custom_timing": true`
  (và có thể thêm `"info_reading_s"` cho thời gian đọc tài liệu trước câu 8).

### Video đề có lẫn trả lời mẫu và phần chữa bài

Khi thi, app **chỉ phát các đoạn đề** đã đánh dấu. Mỗi câu: phát đoạn đề → (đếm giờ chuẩn bị nếu
video chưa có) → bíp, dừng video, hiện đồng hồ đếm ngược, ghi âm → nhảy sang đề câu sau. Phần trả lời
mẫu và phần giáo viên chữa không bao giờ được phát khi thi; sau khi nộp bài, trang xem lại có nút
"Xem trả lời mẫu" và "Xem giáo viên chữa" cho từng câu.

Tạo file mốc (một lần cho mỗi video) ở màn hình **Đánh dấu mốc**:

| Phím | Việc |
|---|---|
| `1`–`9`, `0` (câu 10), `-` (câu 11) | chọn câu |
| `[` / `]` | bắt đầu / kết thúc một đoạn đề (một câu có thể có nhiều đoạn, ví dụ câu 10 nghe hai lần) |
| `A` / `Shift+A` | bắt đầu / kết thúc trả lời mẫu |
| `T` / `Shift+T` | bắt đầu / kết thúc phần giáo viên chữa |
| `Space`, `←`/`→`, `,`/`.` | phát/dừng, tua 1 giây, tua 0,1 giây |

Đánh dấu "Video đã có sẵn thời gian chuẩn bị" nếu đoạn đề đã gồm cả lúc chuẩn bị; khi đó app không đếm
thêm. Bấm "Xem thử" để chạy bản đã cắt mà không ghi âm. Định dạng file: xem
`src/toeic_grader/schemas/timing.schema.json` và `docs/PLAN_PHASE_1.md` mục 2.

Khi đánh dấu mốc, nên tắt bộ gõ tiếng Việt (Unikey/EVKey: chuyển sang chữ E). App vẫn hiểu `ư`/`ơ`
mà Telex sinh ra thay cho `[`/`]`, nhưng sẽ nhắc nếu gặp chữ có dấu khác.

Video nên là `.mp4` (H.264/AAC) hoặc `.webm`; Chrome và Edge phát được cả hai.

**Nếu bạn tự quay màn hình một video đề trên YouTube:**
- Quay **liền một mạch từ đầu đến cuối**, không tua. Đoạn bị tua mất thì không có đề để phát.
- Chỉ quay khung video (bật toàn màn hình bằng phím `F`, hoặc chọn vùng quay đúng khung player). Nếu
  quay cả trình duyệt, đề chỉ chiếm khoảng 1/3 khung hình và chữ rất khó đọc khi thi.
- Tắt phụ đề (CC): phụ đề che đề và hiện luôn lời trả lời mẫu.
- Dán đoạn văn câu 1–2 và câu hỏi vào ô "Text đề" khi đánh dấu: app hiện chữ to bên dưới video, và
  Giai đoạn 2 dùng text này để đối chiếu nội dung.
- Video chỉ để luyện riêng trên máy bạn; app không tải hay chia sẻ video đi đâu.

## Thử nghiệm trên Windows (tiêu chí nghiệm thu Giai đoạn 1)

1. `uv run toeic-app init` một lần (dữ liệu mặc định ở `%LOCALAPPDATA%\toeic-grader`).
2. `uv run toeic-app serve`. Nếu trình duyệt mặc định không phải Chrome/Edge, tự mở
   `http://127.0.0.1:8765` bằng Chrome hoặc Edge. Cho phép dùng mic khi trình duyệt hỏi; nếu không thấy
   hỏi, kiểm tra Windows Settings → Privacy & security → Microphone.
3. Kiểm tra mic, rồi làm trọn đề `mock-001` (khoảng 11 phút), nói thật vào mic ở mọi câu.
4. Trong lúc thi, để ý chữ "Mic tắt" khi đang đọc đề/chuẩn bị và "Mic đang ghi" khi trả lời.
5. Xong bài, lấy mã bài ở trang chủ (mục "Bài đã làm") rồi chạy
   `uv run toeic-app session-info <mã bài>`: cột "Lệch" của cả 11 câu phải trong ±0,20 s.

## Cấu hình

Chép `config.example.toml` thành `config.toml` trong thư mục cấu hình của hệ điều hành
(Windows: `%LOCALAPPDATA%\toeic-grader\config.toml`), hoặc đặt biến `TOEIC_CONFIG` trỏ tới file.
Biến `TOEIC_DATA_DIR` ghi đè thư mục dữ liệu. Không ghi API key vào file cấu hình.

Server chỉ nghe ở `127.0.0.1`, từ chối request có `Origin`/`Host` lạ, và yêu cầu `Origin` hợp lệ cho
mọi request ghi dữ liệu (SPEC 14.2).

## Phát triển

```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest                 # unit + API + e2e (e2e cần Chromium; video thử cần ffmpeg)
uv run pytest -m slow -s      # thi trọn mock-001 theo thời gian thật trong Chromium (~11 phút)
uv run python scripts/make_sample_assets.py   # vẽ lại ảnh đề mẫu (cần Pillow, dev)
```

Test e2e tìm Chromium ở `/opt/pw-browsers/chromium` hoặc biến `TOEIC_E2E_CHROMIUM`; không có thì bỏ qua.
Trên Windows có thể dùng luôn Chrome đã cài (PowerShell):
`$env:TOEIC_E2E_CHROMIUM = "C:\Program Files\Google\Chrome\Application\chrome.exe"`.
Ba test tạo video thử cần `ffmpeg`/`ffprobe` trong PATH; không có thì tự bỏ qua.

Cấu trúc:

```
src/toeic_grader/
  config.py, paths.py       cấu hình và thư mục
  db/                       SQLite + migration (db/migrations/NNNN_*.sql, không sửa file cũ)
  exams/                    bảng thời gian chuẩn, gói đề, file mốc video, tìm đề
  audio/wav.py              đọc WAV, ước lượng nói quá giờ
  sessions.py               tạo bài, lưu bản ghi, xóa bài
  web/                      FastAPI (api.py, security.py) + giao diện HTML/JS thuần (static/)
  schemas/                  JSON schema (manifest, timing)
  sample_exams/mock-001     đề mẫu tự soạn
  cli/                      toeic-app, toeic-mcp (GĐ 3), toeic-grade (GĐ 4)
tests/                      pytest; tests/e2e chạy Chromium với mic giả
```

## Giấy phép

Xem [LICENSES.md](LICENSES.md).
