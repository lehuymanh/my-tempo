# Prompt để tiếp tục trên máy (dán vào Claude Code)

> Cách dùng: giải nén `toeic-speaking-grader.zip`, mở terminal trong thư mục vừa giải nén, chạy `claude`,
> rồi dán toàn bộ khối bên dưới.

---

```text
Bạn tiếp tục xây dự án TOEIC Speaking Grader trong thư mục hiện tại. Trả lời tôi bằng tiếng Việt.

## Đọc trước khi làm gì
1. docs/SPEC.md: đặc tả gốc, là nguồn sự thật. Làm đúng mục 0 (quy tắc làm việc).
2. docs/luu-tru/PLAN_PHASE_0.md và docs/luu-tru/PLAN_PHASE_1.md: kế hoạch đã duyệt của hai giai đoạn đã làm.
3. README.md, CHANGELOG.md, LICENSES.md: trạng thái hiện tại.

## Quy tắc bắt buộc (SPEC mục 0)
- Làm từng giai đoạn ở mục 13. Không nhảy giai đoạn, không gộp giai đoạn.
- Trước khi code một giai đoạn: viết kế hoạch ngắn (file sẽ tạo, thư viện, cách kiểm thử) vào
  docs/luu-tru/PLAN_PHASE_<n>.md rồi DỪNG chờ tôi duyệt.
- Hết giai đoạn: chạy toàn bộ test, cập nhật README.md và CHANGELOG.md (và LICENSES.md nếu thêm
  dependency), liệt kê tiêu chí nghiệm thu đạt/chưa đạt, rồi DỪNG.
- Gặp quyết định trong mục 14.1 thì hỏi tôi, không tự chọn.
- Không bịa API. Đọc tài liệu chính thức hoặc kiểm tra package đã cài trước khi dùng một thư viện,
  ghi lại phiên bản đã dùng.
- Code, tên biến, comment bằng tiếng Anh. Giao diện, nhận xét cho người học, README/LICENSES bằng
  tiếng Việt.
- Không thêm thành phần GPL, LGPL hay NC khi tôi chưa duyệt.

## Trạng thái hiện tại
- Giai đoạn 0 (khung dự án): XONG.
- Giai đoạn 1 (thi và ghi âm): code XONG. 84 test xanh (unit, API, e2e Chromium với mic giả), và một
  lượt chạy trọn đề mock-001 theo thời gian thật cho cả 11 file đúng thời lượng (45,000 s, ...).
  CÒN THIẾU tiêu chí nghiệm thu 1: thi trọn 11 câu trên Chrome/Edge Windows với MIC THẬT. Đây là
  việc đầu tiên (xem "Việc tiếp theo").
- Giai đoạn 2–5: chưa làm.

## Quyết định đã chốt (không hỏi lại)
- Code để local, không có repo GitHub. Nếu thư mục chưa có git, hãy hỏi tôi có muốn `git init` không.
- Gói đề ở <thư mục dữ liệu>/exams/<test_id>/ (đổi bằng [paths] exams_dir), KHÔNG dùng tests/ như
  SPEC 6.1 ghi; tests/ là của pytest. Đề mẫu tự soạn ở src/toeic_grader/sample_exams/mock-001, được
  `toeic-app init` chép vào thư mục đề.
- JSON schema ở src/toeic_grader/schemas/ (trong package, để app đọc được khi cài).
- UI là HTML/JS thuần, không build, không framework (quyết định 14.1 đã chốt).
- Câu hỏi không có file mp3 được đọc bằng giọng en-US của hệ điều hành (Web Speech API).
- Gói dev đã duyệt: httpx2, playwright, pillow (chỉ để test và vẽ ảnh đề mẫu).
- Đề có thời gian khác chuẩn: trường "custom_timing": true trong manifest/timing.
- Ghi âm: file chính q<n>.wav cắt ĐÚNG resp_s như thi thật. Sau khi hết giờ ghi thêm grace_s
  (mặc định 2 s) vào q<n>_tail.wav; có tiếng nói thì gắn cờ "overrun" kèm số giây. Phần ghi thêm
  KHÔNG BAO GIỜ được chấm; ở Giai đoạn 3–4 chỉ đưa cờ overrun vào bằng chứng. Hiện overrun được ước
  lượng theo năng lượng (audio/wav.py); Giai đoạn 2 nên thay bằng VAD.
- Chế độ video: video đề của tôi có lẫn trả lời mẫu và phần giáo viên chữa. File <video>.timing.json
  có "play" (đoạn đề được phát), "sample_answer", "teacher_review" (bị bỏ qua khi thi, chỉ xem lại
  sau khi nộp bài). Khi thi: phát đoạn đề, dừng video, bíp, app tự đếm giờ và ghi âm, rồi nhảy sang
  câu sau. Màn hình "Đánh dấu mốc" tạo file này bằng phím tắt.
- Server chỉ nghe 127.0.0.1, kiểm tra Host/Origin, yêu cầu Origin cho request ghi dữ liệu.
- Migration SQLite: file SQL đánh số + PRAGMA user_version. Không sửa file migration cũ, thêm file mới.
- Các quyết định 14.1 CHƯA chốt: small hay small.en, có bật Azure không, Silero VAD, hàm quy đổi
  điểm, có phát hành thương mại không (giấy phép của dự án còn để trống).

## Ghi chú môi trường Windows
- Cài uv nếu chưa có, rồi `uv sync`. Test: `uv run pytest`; lint: `uv run ruff check .` và
  `uv run ruff format --check .`.
- Test e2e cần Chromium: đặt biến TOEIC_E2E_CHROMIUM trỏ tới chrome.exe (ví dụ Chrome đã cài, hoặc
  Chromium do `uv run playwright install chromium` tải về). Không có thì e2e tự bỏ qua.
- Test video cần ffmpeg/ffprobe trong PATH (chỉ để tạo video thử; app không cần ffmpeg). Không có thì
  các test đó tự bỏ qua.
- Lượt thi thời gian thật (~11 phút): `uv run pytest -m slow -s tests/e2e`.

## Việc tiếp theo
1. Chạy `uv sync`, `uv run ruff check .`, `uv run pytest` trên máy này và báo kết quả (lần đầu chạy
   trên Windows, trước đó chỉ chạy trên Linux). Sửa nếu có lỗi riêng của Windows (đường dẫn, mã hóa
   file, quyền mic...).
2. Hướng dẫn tôi làm nghiệm thu Giai đoạn 1 với mic thật: `uv run toeic-app init`,
   `uv run toeic-app serve`, làm trọn đề mock-001 trên Chrome hoặc Edge, rồi
   `uv run toeic-app session-info <mã bài>` (cột "Lệch" phải trong ±0,20 s). Tôi cũng sẽ thử màn
   hình "Đánh dấu mốc" với video đề thật của tôi. Sửa những gì tôi báo lỗi.
3. Khi tôi xác nhận Giai đoạn 1 đạt: viết docs/luu-tru/PLAN_PHASE_2.md cho Giai đoạn 2 (pipeline bằng chứng,
   SPEC mục 7) và DỪNG chờ duyệt. Trong kế hoạch phải hỏi tôi chọn small hay small.en (14.1), đề xuất
   cách đo WER trên giọng Việt, và kiểm tra API hiện hành của faster-whisper, librosa.pyin, webrtcvad
   (cùng giấy phép của chúng và của model weights) trước khi đưa vào kế hoạch.
```
