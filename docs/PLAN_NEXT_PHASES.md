# Kế hoạch tiếp theo: nhập video đề, chấm bằng Claude, chấm phát âm local

Viết ngày 25/11/2026, **chờ bạn duyệt**. Chưa có dòng code nào cho phần này.

Bạn yêu cầu ngày 25/11:
1. Dán link YouTube hoặc upload video bài mẫu, rồi app làm nốt phần còn lại để thi được.
2. Tìm giải pháp chấm phát âm miễn phí, chính xác hơn.
3. Xem skill `toeic-coach` có dùng để chấm được không, và nối qua MCP hay API.

Theo SPEC mục 0, mỗi giai đoạn có kế hoạch riêng và dừng lại chờ duyệt. Tài liệu này gồm:
- kế hoạch chi tiết cho giai đoạn làm ngay (**2b: nhập video**);
- khung cho các giai đoạn sau, đủ để bạn chọn thứ tự;
- các quyết định cần bạn trả lời (mục 7).

Hai trợ lý Sonnet đã tra cứu phần YouTube và phần chấm phát âm. Mọi con số dưới đây đều kèm nguồn ở mục 11, và
chỗ nào chưa kiểm chứng được thì ghi rõ "chưa kiểm chứng".

## 0. Tóm tắt đề xuất

| Thứ tự | Giai đoạn | Kết quả | Ai làm |
|---|---|---|---|
| 1 | **2b. Nhập video** | Upload file hoặc dán link YouTube → video vào kho đề → mở màn hình đánh dấu, có gợi ý mốc tự động từ tiếng bíp | Sonnet code từng phần, Opus thiết kế, review, gộp |
| 2 | **3. MCP server** (SPEC mục 8) | Trong Claude Desktop, nhắn "chấm bài thi gần nhất" là Claude lấy evidence, chấm và ghi điểm vào app. Dùng chung với skill `toeic-coach` | Opus viết hợp đồng tool và prompt, Sonnet viết tool và test |
| 3 | **5-PA. Chấm phát âm local** (SPEC mục 13, Giai đoạn 5) | Model âm vị (wav2vec2 ONNX) + GOP: chỉ ra **âm nào** yếu ở từ nào, chạy offline | Opus làm thuật toán và hiệu chỉnh, Sonnet làm script đo |
| 4 | **4. Chế độ API** (SPEC mục 9, 12) | Bấm "Chấm" trong app, có báo cáo và log chi phí | Opus viết prompt và kiểm tra schema, Sonnet làm UI báo cáo |

Thứ tự trên đưa chấm phát âm local lên trước chế độ API vì bạn ưu tiên nó. Chế độ MCP không tốn phí API (dùng
gói Claude bạn đang có), nên làm trước chế độ API. Thứ tự là quyết định của bạn (mục 7, câu A).

## 1. Giai đoạn 2b: nhập video (kế hoạch chi tiết)

### 1.1 Hiện trạng

Đã có (Giai đoạn 1–2):
- chép video vào `%LOCALAPPDATA%\toeic-grader\exams\<thư mục>\` bằng tay, app tự thấy (`exams/registry.py`);
- màn hình đánh dấu: phím đánh dấu đoạn đề, `P`/`R`, khung che đồng hồ, chụp khung hình, chép lời nháp, xuất
  gói đề;
- thi bằng video, xem thử.

Thiếu: cách đưa video vào app mà không phải mở thư mục, và việc đánh dấu mốc vẫn phải làm tay từ đầu.

### 1.2 Luồng mới

1. Trang chủ có thẻ **"Thêm đề video"** với hai cách:
   - **Chọn file video** trên máy. Có thanh tiến độ upload.
   - **Dán link YouTube.** Có dòng nhắc điều khoản YouTube (mục 1.5) và thanh tiến độ tải.
2. App kiểm tra video bằng PyAV: có hình và tiếng, dài 5–60 phút, codec trình duyệt phát được (H.264, VP9,
   AV1). HEVC/H.265 bị từ chối kèm hướng dẫn, vì Chrome/Edge trên Windows phát HEVC không ổn định, và muốn
   chuyển mã thì cần libx264 (GPL).
3. Video được lưu vào `<thư mục đề>/<tên>/<tên>.mp4`, kèm `source.json` (link gốc, ngày tải, phiên bản công cụ).
   Tên trùng thì thêm `-2`, `-3`. Không có gì vào repo.
4. App mở ngay màn hình đánh dấu cho video đó.
5. **Gợi ý mốc tự động** (mới): app tách tiếng của video, tìm các tiếng bíp (dùng lại bộ dò Goertzel đã có) và
   các đoạn im lặng dài. Từ đó app đề xuất cửa sổ trả lời của 11 câu, và bạn chỉ cần kiểm tra, kéo chỉnh, rồi
   lưu. Đề xuất chỉ là bản nháp: không có gì được lưu nếu bạn chưa bấm Lưu.
6. Các bước sau đã có sẵn: `P`/`R`, khung che đồng hồ, chụp ảnh tranh/tài liệu, chép lời nháp, xem thử, thi.

### 1.3 YouTube: cách làm và giới hạn

- Thư viện: **yt-dlp** (Unlicense, gói trên PyPI không kèm phần GPL; chỉ bản `.exe` đóng gói sẵn mới kèm GPL,
  app không dùng bản đó). Không cài `yt-dlp[default]`, vì nhóm đó kéo theo mutagen (GPL-2.0+); các gói
  cần thiết khác (`yt-dlp-ejs` (Unlicense), brotli, pycryptodomex, websockets…) được liệt kê riêng.
- Từ tháng 11/2025, YouTube buộc yt-dlp phải có **trình chạy JavaScript** (Deno, Node ≥ 22 hoặc QuickJS).
  Đề xuất: gói `deno` trên PyPI (MIT, đóng gói bản Deno chính thức). Việc yt-dlp tự nhận ra `deno` cài bằng pip
  **chưa kiểm chứng**, sẽ thử đầu tiên.
- Máy bạn không có ffmpeg, nên yt-dlp không ghép được hình và tiếng tách rời. Có hai mức chất lượng:
  - **Nhanh, 360p:** định dạng gộp sẵn hình+tiếng (itag 18). Vẫn còn năm 2026 nhưng đôi khi YouTube không cấp.
    360p khó đọc chữ tài liệu câu 8.
  - **Nét (720p/1080p):** tải hình H.264 và tiếng m4a riêng, rồi app tự ghép bằng PyAV (chỉ đóng gói lại, không
    chuyển mã). Cách này **chưa kiểm chứng**; sẽ làm thử trước (bước 2b.1). Nếu không ổn, chỉ còn 360p.
- Lỗi hay gặp:
  - video giới hạn tuổi, chỉ cho hội viên hoặc riêng tư → cần cookie đăng nhập;
  - "Sign in to confirm you're not a bot" → cần cookie;
  - chặn theo vùng → không có cách vượt.

  App báo lỗi bằng tiếng Việt. Việc đọc cookie từ trình duyệt **tắt mặc định**, bạn tự bật cho từng lần tải,
  và cookie không bao giờ được ghi vào log.
- yt-dlp hỏng theo YouTube vài tuần một lần. App hiện phiên bản yt-dlp trên thẻ nhập video, và khi tải lỗi thì
  gợi ý lệnh cập nhật:
  `uv sync --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs`.
  App không tự cập nhật thư viện khi đang chạy.
- yt-dlp và deno là phần **tùy chọn** (`uv sync --extra youtube`). Thiếu chúng thì upload file vẫn chạy bình
  thường, còn ô dán link báo cần cài thêm.

### 1.4 Upload file

- Upload bằng `XMLHttpRequest`, vì `fetch` không báo được tiến độ upload. Thân request là luồng byte thô
  (`application/octet-stream`), tên file nằm trong query, nên không phải tạo thêm một bản tạm của multipart.
- Server ghi từng khối 1 MB vào `<thư mục đề>/.incoming/<uuid>.part`. Vượt giới hạn (`[import] max_upload_mb`,
  mặc định 4096) thì trả 413 và xóa file dở. Kiểm tra xong mới đổi tên thành file thật. Lúc khởi động, app dọn
  file `.part` cũ.
- Tên file được làm sạch: bỏ đường dẫn, bỏ ký tự lạ, giữ phần mở rộng `.mp4`, `.webm` hoặc `.m4v`.
- Vẫn giữ kiểm tra `Origin` và chỉ lắng nghe 127.0.0.1 như các endpoint khác.

### 1.5 Điều khoản YouTube (bạn quyết)

Điều khoản YouTube (mục "Permissions and Restrictions") không cho phép tải nội dung về nếu YouTube không cho
phép rõ ràng hoặc chủ video không đồng ý bằng văn bản. App sẽ hiện một dòng nhắc như vậy ở ô dán link, và chỉ
tải từng video một (không tải playlist). Bạn quyết có làm phần YouTube hay chỉ làm upload (mục 7, câu B).
Upload file thì không vướng điều này.

### 1.6 File sẽ tạo hoặc sửa

| File | Việc |
|---|---|
| `src/toeic_grader/exams/importer.py` (mới) | `probe_video`, `safe_slug`, `unique_folder`, `finalize_upload`, `download_youtube` (nạp yt-dlp lúc cần, nhận `ydl_factory` để test không cần mạng), `remux_av` (PyAV), `ImportJobs` (một luồng nền, tiến độ, hủy) |
| `src/toeic_grader/exams/auto_marks.py` (mới) | Dò tiếng bíp và khoảng lặng trong tiếng video → bản nháp mốc 11 câu |
| `src/toeic_grader/web/api.py` | `POST /api/videos/upload`, `POST /api/videos/import-youtube`, `GET`/`DELETE /api/videos/jobs/{id}`, `GET /api/videos/capabilities`, `POST /api/exam/suggest-marks` |
| `src/toeic_grader/config.py`, `config.example.toml` | Mục `[import]`: `max_upload_mb`, `max_minutes`, `youtube_enabled`, `cookies_from_browser` (mặc định tắt) |
| `src/toeic_grader/web/static/index.html`, `js/home.js`, `css/app.css` | Thẻ "Thêm đề video": chọn file, dán link, chọn chất lượng, thanh tiến độ, nhắc điều khoản |
| `src/toeic_grader/web/static/marker.html`, `js/marker.js` | Nút "Gợi ý mốc tự động", hiện bản nháp để chỉnh |
| `pyproject.toml`, `uv.lock` | Nhóm tùy chọn `youtube`: yt-dlp, yt-dlp-ejs, deno và các gói phụ (không có mutagen) |
| `tests/test_importer.py`, `tests/test_auto_marks.py` (mới), `tests/test_api.py`, `tests/test_security.py` | Xem 1.7 |
| `README.md`, `CHANGELOG.md`, `LICENSES.md` | Cập nhật cuối giai đoạn |

### 1.7 Kiểm thử (không cần mạng)

- Video thử 2–6 s tạo bằng PyAV (helper đã có).
- Upload:
  - file hợp lệ thì hiện trong `/api/exams`;
  - vượt giới hạn thì trả 413 và không còn file `.part`;
  - file chữ đặt tên `.mp4` thì trả 400;
  - tên trùng thì thành `-2`;
  - tên có `../` thì bị làm sạch;
  - thiếu `Origin` thì trả 403.
- YouTube: `ydl_factory` giả ghi video thử và gọi `progress_hooks`. Kiểm tra:
  - các trạng thái của job;
  - link không phải YouTube bị từ chối;
  - link playlist chỉ lấy một video;
  - hủy giữa chừng thì không để lại file.
- Ghép hình và tiếng bằng PyAV: từ hai file thử (chỉ hình, chỉ tiếng) ra một mp4 phát được; thời lượng khớp
  ±0,1 s.
- Gợi ý mốc: tạo tiếng thử có 11 tiếng bíp ở mốc biết trước; mốc đề xuất phải lệch dưới 0,3 s.
- E2E (Chromium): upload video thử → tự sang màn hình đánh dấu → bấm gợi ý mốc → lưu → bài hiện "Sẵn sàng".
- Kiểm tra tay trên máy bạn: một link YouTube thật và một file video thật.

### 1.8 Tiêu chí đạt

1. Upload video 1 GB trên máy bạn có thanh tiến độ, xong thì vào thẳng màn hình đánh dấu.
2. Dán link YouTube một đề mẫu → video vào kho đề và mở được màn hình đánh dấu. Riêng tiêu chí này có thể bị
   YouTube chặn, không phụ thuộc vào code.
3. Gợi ý mốc tự động đúng ít nhất 9/11 cửa sổ trả lời trên video đề mẫu của bạn (lệch dưới 1 s). Nếu video
   không có tiếng bíp rõ thì báo "không gợi ý được" và để bạn đánh dấu tay.
4. Toàn bộ test xanh, không test nào cần mạng.

### 1.9 Các bước nhỏ và chia việc

| Bước | Việc | Người làm |
|---|---|---|
| 2b.1 | Làm thử: yt-dlp + deno lấy được định dạng 360p; PyAV ghép hình và tiếng 720p. Chỉ là script trong `scripts/`, chưa vào app | Sonnet, Opus đọc kết quả |
| 2b.2 | `importer.py` + endpoint upload + test | Sonnet A |
| 2b.3 | Job YouTube + capabilities + test với downloader giả | Sonnet B (sau 2b.2, cùng file `importer.py`) |
| 2b.4 | Thẻ "Thêm đề video" trên trang chủ | Sonnet C (chỉ sửa file static, song song với 2b.2) |
| 2b.5 | `auto_marks.py` + nút trên màn hình đánh dấu | Opus |
| 2b.6 | Review mọi diff, chạy toàn bộ test, e2e, cập nhật README, CHANGELOG, LICENSES | Opus |

Hai trợ lý không bao giờ sửa cùng một file cùng lúc. Opus đọc lại từng diff trước khi gộp, không commit khi bạn
chưa bảo.

## 2. Skill `toeic-coach`: dùng được không, nối thế nào

### 2.1 Skill này là gì

Đó là một plugin cài trong Claude Desktop của bạn: `SKILL.md`, 10 file tham khảo (`ets-reference.md`,
`scoring-protocol.md`, `speaking.md`…) và 4 script (`estimate_scaled.py`, `build_report.py`, `transcribe.py`…).
Nó là **hướng dẫn cho Claude** (rubric, quy trình chống chấm nương tay, mẫu phản hồi tiếng Việt, mã lỗi, bài
tập), **không phải một dịch vụ** có API để app gọi. Claude không nghe được âm thanh (SPEC 2.1). Chính skill
cũng ghi: nếu chỉ có transcript thì điểm nói chỉ là "trần", độ tin cậy tối đa Trung bình, và không bao giờ chấm
câu 1–2 từ chữ.

Vì vậy skill và app **bổ sung cho nhau**:
- app đo âm thanh (transcript, độ trôi chảy, ngữ điệu, và sau Giai đoạn 5-PA là phát âm theo âm vị);
- skill giúp Claude chấm và nhận xét theo rubric ETS, bằng tiếng Việt, đúng giọng bạn đã quen.

### 2.2 Chế độ MCP (Giai đoạn 3): dùng skill nguyên trạng, không cần copy

Trong Claude Desktop, bạn bật cả plugin `toeic-coach` và MCP server `toeic-speaking` của app. Khi bạn nhắn
"chấm bài thi gần nhất":
1. Skill được nạp, vì nó tự kích hoạt khi bạn nhắc TOEIC hoặc chấm bài.
2. Claude gọi các tool của app: `get_session_overview`, rồi `get_item_evidence` cho từng câu (kèm ảnh câu 3–4 và
   8–10), rồi `get_rubric`.
3. Claude chấm theo rubric của skill, dựa trên evidence đo được.
4. Claude ghi điểm vào app bằng `submit_item_grade` (schema ItemGrade, SPEC mục 11) và `submit_session_summary`.

Hai chỗ skill và SPEC khác nhau, nên prompt `grade_session` của app sẽ nói rõ thứ tự ưu tiên:
- **Khoảng điểm 0–200:** SPEC cấm để Claude tự tính (14.3), còn skill dùng `estimate_scaled.py`. Điểm lưu vào
  app luôn do app quy đổi (`submit_session_summary` trả về). Trong khung chat, Claude vẫn có thể trình bày theo
  mẫu của skill, nhưng phải dùng khoảng điểm app trả về.
- **Quy tắc "điểm trần" của skill:** app gửi số đo âm thanh thật, không chỉ chữ. Prompt hướng dẫn Claude coi đó
  là bằng chứng đo bằng máy, có giới hạn ghi trong `measurement_limits`, và vẫn để độ tin cậy thấp khi bằng
  chứng yếu.

Ưu điểm: miễn phí theo gói Claude của bạn, không phải chép nội dung skill vào app.
Nhược điểm: phải mở Claude Desktop, và không chạy trên Claude web hay điện thoại (SPEC 8).

### 2.3 Chế độ API (Giai đoạn 4): ba cách, đề xuất cách 1

1. **Đề xuất: đọc file tham khảo của skill lúc chạy.** Cấu hình `[grading] coach_skill_dir` trỏ tới thư mục
   skill trên máy. App ghép `ets-reference.md`, `scoring-protocol.md` và `speaking.md` vào sau prompt chấm của
   SPEC mục 10, rồi đánh dấu `cache_control` để chỉ trả tiền đọc cache từ câu thứ hai. Kết quả vẫn ép theo
   schema ItemGrade (`output_config.format`). Nội dung skill không nằm trong repo, trừ khi bạn xác nhận bạn có
   quyền với nó (mục 7, câu D).
2. **Không đề xuất: tải skill lên Anthropic (Skills API) và chạy trong container code execution.** Cách này cần
   beta `code-execution-2025-08-25` và tool `code_execution_20260521`. Nó tốn thêm thời gian container, gửi
   skill lên tổ chức Anthropic của bạn, và các script của skill trùng việc app đã làm (quy đổi điểm, báo cáo).
3. **Không làm được: MCP connector của Messages API.** Nó chỉ gọi được server HTTP công khai, không gọi được
   server stdio trên máy bạn (SPEC 2.4).

## 3. Chấm phát âm: các phương án miễn phí

### 3.1 Vì sao cần

Bạn đã thấy ở câu 1: Whisper viết "borrowable" thay vì "borrow books". Whisper luôn đổi âm nghe được thành một
từ tiếng Anh có thật, nên không cho biết âm nào sai. Muốn chỉ ra âm nào yếu thì cần một model nhận dạng **âm
vị** và phép đo GOP (goodness of pronunciation): so âm vị đáng lẽ phải có (lấy từ từ điển CMU) với xác suất
model nghe được ở đúng đoạn đó.

### 3.2 So sánh

| Phương án | Giấy phép | Offline | Độ chính xác đã công bố | Ghi chú |
|---|---|---|---|---|
| **A. wav2vec2 âm vị (ONNX INT8) + GOP tự viết bằng numpy** | Weights Apache-2.0 (`facebook/wav2vec2-lv-60-espeak-cv-ft`, `-xlsr-53-espeak-cv-ft`) | Có | Tương quan với điểm chuyên gia ở mức âm vị (PCC, speechocean762): GOP đơn giản ≈ 0,45; thêm đặc trưng và hồi quy ≈ 0,58; mô hình Transformer ≈ 0,65 (người với người ≈ 0,68 ở mức câu) | Đúng như SPEC Giai đoạn 5 đã nêu. Khoảng 350 MB bản INT8, ước tính ~2 s cho câu 60 s (chưa đo) |
| B. Azure Pronunciation Assessment | Dịch vụ trả phí, có gói miễn phí 5 giờ/tháng (chưa rõ có tính phần chấm phát âm không) | Không | Điểm theo âm vị, từ, trôi chảy, ngữ điệu (chỉ en-US) | Gửi giọng nói lên cloud; Microsoft ghi không lưu dữ liệu. Câu > 30 s phải dùng chế độ liên tục, không có `EnableMiscue` |
| C. SpeechSuper, Speechace, ELSA API | Trả phí, có dùng thử | Không | Không có số đo độc lập | Không tìm thấy điều khoản riêng tư, không đề xuất |
| D. Montreal Forced Aligner, Charsiu, Kaldi GOP | MIT nhưng cần Kaldi/conda hoặc torch | Có | — | Quá nặng cho Windows, laptop 8 GB. Loại |

**Đề xuất: A**, kèm B là tùy chọn tắt mặc định (đúng SPEC 2.7 và 14.2). C và D loại.

### 3.3 Các bẫy giấy phép đã kiểm tra

- **espeak-ng là GPL-3.** Các model "espeak" chỉ được huấn luyện với nhãn do espeak tạo ra; app không cần chạy
  espeak. App tạo âm vị chuẩn từ **từ điển CMU** (BSD-2, đã dùng ở Giai đoạn 2, lần này giữ cả phiên âm
  ARPAbet), rồi đổi sang ký hiệu của model bằng một bảng ánh xạ tự viết.
- **L2-ARCTIC là CC BY-NC 4.0.** Bộ này có giọng người châu Á nói tiếng Anh, nhưng không dùng để hiệu chỉnh nếu
  bạn chưa duyệt.
- **speechocean762 là CC BY 4.0.** 5.000 câu, người nói tiếng Trung, một nửa là trẻ em, điểm do 5 chuyên gia
  chấm ở mức câu, từ và âm vị. Dùng được để hiệu chỉnh, nhưng giọng khác người Việt.
- **Weights MMS forced-aligner là CC-BY-NC.** Không dùng.

### 3.4 Giới hạn phải nói thẳng

- PCC 0,45–0,65 nghĩa là máy **chỉ ra được chỗ đáng nghi**, nhưng chưa đủ tin để thành một điểm phát âm riêng.
  App sẽ hiện "âm có thể chưa chuẩn" ở từng từ (ví dụ âm cuối /s/ trong "books"), và gửi cho Claude như bằng
  chứng kèm độ tin cậy. App không hiện một con số "điểm phát âm".
- Chưa có số đo nào công bố cho bản INT8. Phải hiệu chỉnh ngưỡng trên **đúng file INT8 sẽ dùng** (SPEC 13).
- Máy bạn không có GPU nên không huấn luyện lại model được. Kế hoạch là dùng model có sẵn, không huấn luyện,
  chỉ ánh xạ ký hiệu. Nếu kết quả kém, phương án huấn luyện lại trên GPU thuê là quyết định riêng của bạn.

### 3.5 Khung Giai đoạn 5-PA (sẽ có kế hoạch chi tiết riêng)

1. **Đo thử (dev):** xuất 1–2 model sang ONNX. Bước này cần torch, nhưng **chỉ trong nhóm dev**, app chạy thật
   không cần torch. Lượng tử hóa INT8 chỉ ở các phép nhân ma trận, giữ phần convolution ở fp32. Đo tỉ lệ sai âm
   vị, tốc độ và RAM trên bài thi của bạn và một phần speechocean762.
2. **Âm vị chuẩn:** từ điển CMU (ARPAbet) đổi sang bộ ký hiệu của model. Từ không có trong từ điển thì ghi
   "không đo", không đoán.
3. **GOP:** căn Viterbi trên xác suất CTC (numpy), tính GOP từng âm, gộp lên từng từ. Nếu một âm khác có xác
   suất cao hơn rõ rệt ở cùng đoạn (ví dụ /t/ thay /θ/) thì ghi lại; gợi ý lỗi hay gặp của người Việt chỉ hiện
   khi bằng chứng chỉ vào đúng âm đó (SPEC 7.6).
4. **Hiệu chỉnh:** trên speechocean762, công bố PCC thật đo được trong README.
5. **Hiển thị:** trang xem lại tô các âm nghi sai trong từ, bấm để nghe lại. Evidence có thêm mục
   `pronunciation.phone_level`.
6. **RAM:** Whisper và model âm vị chạy lần lượt, model không dùng thì giải phóng. Mục tiêu RAM đỉnh vẫn dưới
   2,5 GB.

## 4. Giai đoạn 3: MCP server (khung)

Theo đúng SPEC mục 8:
- `toeic-mcp`: MCP Python SDK v2 (`MCPServer`), stdio, tên `toeic-speaking`;
- 7 tool, 2 resource, prompt `grade_session`, gói `.mcpb`, hướng dẫn cài vào Claude Desktop.

Thêm phần nối với `toeic-coach` (mục 2.2).

Trước khi code sẽ đọc lại tài liệu MCP SDK và `.mcpb` mới nhất (SPEC 0.5).

Đạt khi (SPEC 13):
- MCP Inspector gọi được mọi tool;
- trong Claude Desktop, câu "chấm bài thi gần nhất" chạy hết quy trình và lưu đủ 11 điểm câu cùng tổng kết;
- grade sai schema bị từ chối với thông báo rõ.

## 5. Giai đoạn 4: chế độ API (khung)

Theo SPEC mục 9 và 12:
- model đặt trong config, mặc định `claude-sonnet-5-5`, kiểm tra bằng Models API khi khởi động;
- prompt chấm và rubric có `cache_control`;
- kết quả ép theo schema ItemGrade bằng `output_config.format`, rồi kiểm tra thêm ràng buộc bằng code;
- tối đa 3 request song song, retry khi lỗi 429/5xx;
- API key lưu bằng `keyring`;
- log token và chi phí;
- báo cáo hiện khoảng điểm do app tính.

Thêm cách 1 ở mục 2.3 để dùng nội dung `toeic-coach`. Model Claude chỉ được đổi theo cấu hình, không hard-code.

## 6. Việc còn treo từ Giai đoạn 2

Hai việc này không chặn Giai đoạn 2b, nhưng cần làm trước Giai đoạn 5-PA:
- Ghi bộ đo WER và chạy `asr-eval` để chốt `small` hay `small.en`.
- Thi thử với mic thật để xác nhận đã chặn được tiếng bíp và đồng hồ chạy đúng.

## 7. Cần bạn trả lời

- **A. Thứ tự giai đoạn.** Đề xuất: 2b → 3 (MCP) → 5-PA (phát âm local) → 4 (API). Hoặc bạn muốn khác?
- **B. YouTube.** Làm cả upload lẫn dán link YouTube (thêm yt-dlp, Unlicense, và deno, MIT, ở nhóm tùy chọn;
  hiện dòng nhắc điều khoản), hay chỉ làm upload?
- **C. Gợi ý mốc tự động từ tiếng bíp.** Có làm trong 2b không?
- **D. Nội dung `toeic-coach`.**
  - Bạn có phải tác giả hoặc có quyền dùng nội dung skill này không?
  - Nếu có: app được chép phần rubric vào `prompts/` trong repo không, hay chỉ đọc từ thư mục skill trên máy
    lúc chạy (đề xuất)?
- **E. Phát âm local.**
  - Đồng ý dùng torch **chỉ trong nhóm dev** để xuất ONNX không?
  - Đồng ý hiệu chỉnh bằng speechocean762 (CC BY 4.0) và không dùng L2-ARCTIC (NC) không?
  - Đồng ý chỉ hiện "âm nghi sai", không hiện điểm số phát âm, không?
- **F. Azure Pronunciation Assessment** (gửi giọng lên cloud, tắt mặc định): để Giai đoạn 5 sau, hay bỏ hẳn?

### 7.1 Bạn đã trả lời (25/11/2026)

| Câu | Quyết định |
|---|---|
| A | Theo đề xuất: 2b → 3 (MCP) → 5-PA (phát âm local) → 4 (API) |
| B | Làm cả YouTube lẫn upload file |
| C | Làm gợi ý mốc tự động từ tiếng bíp |
| D | Theo đề xuất (chỉ đọc skill trên máy lúc chạy, không chép vào repo), **kèm đánh giá skill bám sát hướng dẫn chấm ETS đến đâu** |
| E | **Nghiên cứu thêm** các giải pháp và những gì cộng đồng đang phát triển, dùng; chốt sau khi có kết quả |
| F | **Bỏ hẳn Azure.** Không có thành phần nào gửi giọng nói lên dịch vụ chấm phát âm trên cloud. SPEC 2.7 và mục Azure ở Giai đoạn 5 không làm |

Giai đoạn 2b được duyệt và bắt đầu code. Kết quả đánh giá skill (D) và nghiên cứu phát âm (E) sẽ được ghi vào tài
liệu này trước khi lập kế hoạch chi tiết Giai đoạn 3 và 5-PA.

## 9. Đánh giá skill `toeic-coach` so với hướng dẫn chấm của ETS (câu D)

Một trợ lý Sonnet đã đọc các file Speaking của skill và đối chiếu với ba tài liệu ETS:
- trang giới thiệu bài thi trên ets.org (chỉ đọc bảng cấu trúc đề);
- Score User Guide (PDF);
- sổ tay thí sinh ETS Global bản 08/2025.

Opus đã kiểm tra lại riêng điểm về câu 11 trong sổ tay.

**Kết luận chung:** phần Speaking của skill bám sát ETS về cấu trúc đề, thang điểm (câu 1–2 có hai điểm 0–3,
câu 3–10 thang 0–3, câu 11 thang 0–5), lời mô tả từng mức điểm, quy tắc cho 0 điểm và các mốc CEFR. Phần khác
ETS nằm ở những quy tắc skill tự thêm, và ở bảng quy đổi 0–200.

| Nội dung | Đánh giá | Ghi chú |
|---|---|---|
| Cấu trúc đề, thời gian, câu 10 nghe hai lần | Khớp | Riêng **thời gian chuẩn bị câu 11** thì chính các nguồn ETS không thống nhất (xem dưới) |
| Thang điểm, lời mô tả các mức | Khớp, diễn đạt lại nhẹ | Câu 3–4 skill thêm vài chữ không có trong ETS ("isolated words", thứ tự tả) |
| 0 điểm và quy tắc "chỉ đọc lại đề" | Khớp một phần | Skill thêm luật "câu 5–10 chủ yếu lặp lại đề thì 1 điểm"; ETS chỉ coi việc lặp đề là một dấu hiệu, SPEC chỉ áp luật này cho câu 11 |
| "Phân vân thì chọn điểm thấp hơn", chống chấm nương tay | Skill tự thêm | ETS chấm theo mức mô tả phù hợp nhất. SPEC mục 10 mềm hơn: chỉ hạ điểm khi bằng chứng quyết định là đáng tin |
| "Không chấm câu 1–2 từ chữ", điểm chỉ là trần | Skill tự thêm, hợp với app | App có số đo âm thanh, nên chấm câu 1–2 được nhưng với độ tin cậy thấp |
| Quy đổi 0–200 (`estimate_scaled.py`) | Không chính thức, tự dựng | ETS không công bố bảng quy đổi. Biên ±10 hẹp hơn sai số chuẩn ~11 của ETS và hẹp hơn mức ±15 của SPEC |
| Câu 8–10 sai/thiếu một thông tin thì tối đa 2 | Chặt hơn ETS | |
| Trả lời theo mẫu học thuộc thì tối đa 3 ở câu 8, 11 | Chặt hơn ETS và trái SPEC | |
| Ngưỡng tốc độ nói (ví dụ "B2 ≈ 118 từ/phút") | Không có nguồn | |
| Mã lỗi P-END, P-SND… và danh sách lỗi hay gặp của người Việt | Hữu ích | Chỉ được nêu khi bằng chứng chỉ vào đúng từ đó (SPEC 7.6) |

**Áp dụng vào app:**
- **Dùng nguyên:** lời mô tả rubric, nguyên tắc không chấm điều không có bằng chứng, danh sách chống chấm
  nương tay (dài không có nghĩa là tốt; không chấm theo công sức hay tâm trạng), bộ mã lỗi, độ dài bài mẫu theo
  từng câu, mốc CEFR (có trang nguồn).
- **Dùng nhưng sửa:**
  - bỏ luật "câu 5–10 lặp đề thì 1 điểm";
  - "phân vân thì chọn thấp" chỉ dùng để hạ độ tin cậy, không dùng để hạ điểm (theo SPEC 10);
  - gợi ý lỗi phát âm chỉ hiện khi có bằng chứng.
- **App ghi đè:**
  - quy đổi 0–200 luôn do app tính (SPEC 12, 14.3);
  - bỏ trần điểm cho câu trả lời theo mẫu;
  - chấm câu 1–2 từ evidence với độ tin cậy thấp;
  - nhãn "điểm trần" thay bằng `measurement_limits` của từng câu;
  - phong cách trả lời, thẻ học viên và giới hạn độ dài là của skill, app không dùng.

Prompt `grade_session` (Giai đoạn 3) và prompt API (Giai đoạn 4) sẽ ghi rõ các điểm ghi đè này.

**Phát hiện cần bạn quyết:** sổ tay thí sinh ETS Global bản 08/2025 ghi câu 11 có **15 giây** chuẩn bị (hai
chỗ, trang 28). Trang ets.org và SPEC mục 3 ghi 45 giây, và app đang dùng 45 giây. Đề xuất: giữ 45 giây làm mặc
định, thêm tùy chọn cấu hình 15 giây, và nhờ bạn hỏi IIG Việt Nam xem bài thi tại Việt Nam đang dùng bao nhiêu.

## 10. Nghiên cứu thêm về chấm phát âm: cộng đồng đang làm gì (câu E)

Một trợ lý Sonnet đã khảo sát thêm các dự án mã nguồn mở, model mới 2024–2026, bộ công cụ chạy ONNX, các cách
không cần model âm vị, tài nguyên riêng cho người Việt, và cách các app luyện phát âm trình bày phản hồi.

**Điều chỉnh so với mục 3:**
> Sửa ngày 26/11: con số 0,44–0,46 ở điểm 1 là đo trên bộ giọng trẻ em MPC, không phải speechocean762; giấy
> phép bản ONNX của ZIPA chưa xác nhận. Xem `PLAN_PHASE_5PA.md` mục 3.

1. **Vẫn chọn wav2vec2 âm vị + ONNX, nhưng dùng GOP theo logit (MaxLogit)** thay cho GOP theo xác suất. Một
   nghiên cứu năm 2025 trên đúng họ model này, đo trên speechocean762, cho PCC mức âm vị 0,44–0,46 với MaxLogit
   so với 0,28–0,30 với cách cũ. Cách này cũng dễ viết bằng numpy hơn.
2. **ZIPA-CR (64M tham số, 2025)** là model nhận dạng âm vị thứ hai đáng cân nhắc:
   - code MIT, weights CC BY 4.0 (tránh các bản `ns`, giấy phép CC BY-NC-SA);
   - có sẵn bản ONNX INT8, nhỏ hơn wav2vec2 gần 5 lần;
   - trên tập giọng người học (L2), bài báo báo lỗi đặc trưng âm vị thấp hơn wav2vec2.

   Dùng làm **ý kiến thứ hai**: chỉ báo một âm khi cả hai model cùng cho là lệch.
3. **"Nghe được âm gì so với âm đúng":** app cho model tự giải mã âm vị, so với âm chuẩn trong từ điển CMU, rồi
   ghi kiểu "/θ/ có thể nghe thành /t/". Ý tưởng lấy từ OpenPronounce, nhưng không dùng code của nó (AGPL).

**Bài học từ cộng đồng (quan trọng cho cách hiển thị):**
- Dự án mở được dùng nhiều nhất mà trợ lý tìm thấy ghi rằng **giám khảo người bác bỏ 54% số từ máy đánh dấu
  sai**.
- Phàn nàn lớn nhất về ELSA là báo sai một âm đúng.

Vì vậy app sẽ:
- chỉ báo **tối đa 3–5 âm nghi sai mỗi câu**, xếp theo độ chắc;
- chỉ báo khi hai tín hiệu cùng đồng ý;
- ghi rõ "có thể", kèm âm đúng và âm nghe được;
- có nút "âm này đúng" để bạn đánh dấu chỗ máy báo sai, dùng để chỉnh ngưỡng.

**Không dùng được:**

| Tên | Lý do |
|---|---|
| Allosaurus | GPL-3 |
| OpenPronounce | AGPL-3 |
| CrisperWhisper | weights cấm thương mại |
| ctc-forced-aligner | model mặc định là MMS, CC-BY-NC |
| sherpa-onnx | Apache-2.0 nhưng không có model âm vị |
| POWSM | cần torch và espnet, chưa có bản ONNX; theo dõi tiếp |

**Tài nguyên cho người Việt:**
- Chỉ có L2-ARCTIC (4 người Việt trong 24 người nói, có nhãn lỗi thay/bỏ/thêm âm), nhưng giấy phép NC.
- Không có model hay bộ dữ liệu mở nào cho tiếng Anh giọng Việt.

Muốn chỉnh ngưỡng cho đúng giọng người Việt thì cần **một bộ nhỏ 50–100 câu của chính người học Việt, có giáo
viên đánh dấu lỗi**. Không dữ liệu công khai nào thay được bộ này.

**Câu hỏi cho bạn** (trả lời trước khi lập kế hoạch chi tiết Giai đoạn 5-PA):
- **E1.** Chọn wav2vec2 + MaxLogit GOP làm chính, ZIPA làm ý kiến thứ hai?
- **E2.** Có dùng L2-ARCTIC (NC) **chỉ để tự đánh giá nội bộ** (không huấn luyện, không phát hành gì lấy từ nó)
  không?
- **E3.** torch chỉ dùng lúc phát triển (xuất ONNX, đo đạc), app chạy thật chỉ cần onnxruntime + numpy?
- **E4.** Ưu tiên ít báo sai (bỏ sót một số lỗi thật) làm mặc định?
- **E5.** Ai thu bộ 50–100 câu có giáo viên đánh dấu lỗi để chỉnh ngưỡng? Bạn tự ghi và nhờ giáo viên được không?

## 11. Nguồn (tra ngày 25/11/2026)

- yt-dlp và giấy phép: https://pypi.org/project/yt-dlp/, https://github.com/yt-dlp/yt-dlp (mục License,
  THIRD_PARTY_LICENSES.txt)
- YouTube cần trình chạy JS (EJS): https://github.com/yt-dlp/yt-dlp/issues/15012, https://github.com/yt-dlp/yt-dlp/wiki/EJS
- Gói `deno` trên PyPI: https://pypi.org/project/deno/
- Định dạng 360p gộp sẵn và SABR: https://github.com/yt-dlp/yt-dlp/issues/16150, https://github.com/yt-dlp/yt-dlp/issues/12482
- Lỗi cần cookie, giới hạn tải: https://github.com/yt-dlp/yt-dlp/wiki/Extractors
- Điều khoản YouTube: https://www.youtube.com/t/terms
- Upload file trong FastAPI: https://fastapi.tiangolo.com/tutorial/request-files/
- Model âm vị: https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft,
  https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft, bài báo https://arxiv.org/abs/2109.11680
- Mẫu ONNX INT8 giữ convolution ở fp32: https://huggingface.co/robg/speako-phoneme-recognizer
- GOP dựa trên CTC và số PCC trên speechocean762: https://arxiv.org/html/2507.16838v3; GOPT:
  https://arxiv.org/abs/2205.03432
- speechocean762 (CC BY 4.0): https://www.openslr.org/101/
- L2-ARCTIC (CC BY-NC 4.0): https://psi.engr.tamu.edu/l2-arctic-corpus/
- espeak-ng (GPL-3): https://github.com/espeak-ng/espeak-ng
- Azure Pronunciation Assessment: https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-pronunciation-assessment,
  giá https://azure.microsoft.com/en-us/pricing/details/speech/, riêng tư
  https://learn.microsoft.com/legal/cognitive-services/speech-service/speech-to-text/data-privacy-security
- Agent Skills trong Messages API (container, code execution): tài liệu Claude API, mục Agent Skills
- GOP theo logit trên wav2vec2 espeak (speechocean762): https://arxiv.org/html/2506.12067v2
- ZIPA: https://github.com/lingjzhu/zipa, bài báo https://arxiv.org/html/2505.23170v1
- OpenPronounce (AGPL-3.0, chỉ tham khảo ý tưởng): https://github.com/Halleck45/OpenPronounce
- POWSM: https://huggingface.co/espnet/powsm
- Allosaurus (GPL-3.0): https://github.com/xinjli/allosaurus; sherpa-onnx: https://github.com/k2-fsa/sherpa-onnx
- Sổ tay thí sinh ETS Global 08/2025 (câu 11: 15 giây chuẩn bị, trang 28):
  https://www.de.ets.org/content/dam/ets-org/de/pdfs/toeic/toeic-4-skills-tests-examinee-handbook.pdf
