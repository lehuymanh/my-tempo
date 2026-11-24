# Kế hoạch Giai đoạn 1: thi và ghi âm

Mục tiêu (SPEC mục 13): gói đề và chế độ video tự do, đồng hồ và tiếng bíp đúng mục 3, kiểm tra mic trước khi thi, lưu WAV 16 kHz mono. Kèm một đề mẫu tự soạn và lệnh `validate-test`.

Đạt khi:
1. Thi trọn 11 câu trên Chrome hoặc Edge (Windows).
2. Thời lượng file khớp cửa sổ trả lời ±0,2 s.
3. Mic đóng khi đang phát đề.

Đã chốt: UI viết bằng HTML/JS thuần, không có bước build và không dùng framework (bạn chọn ngày 24/11).

Giai đoạn này **không** có VAD, ASR, chấm điểm hay gọi Claude. Session dừng ở trạng thái `recorded`.

## 1. Luồng người dùng

1. **Trang chủ:** danh sách đề trong `exams/` (cả gói đề và video có file timing), danh sách session cũ, nút xóa session.
2. **Kiểm tra mic:** xin quyền mic, hiện thanh mức âm, ghi thử 5 giây rồi phát lại. Báo khi tiếng quá nhỏ, bị rè (clipping) hoặc không có tín hiệu. Phải qua bước này mới vào thi được.
3. **Thi (gói đề):** chạy theo đúng trình tự mục 3:
   - Câu 1–2: hiện đoạn đọc, chuẩn bị 45 s, bíp, trả lời 45 s.
   - Câu 3–4: hiện ảnh, chuẩn bị 45 s, bíp, trả lời 30 s.
   - Câu 5–7: hiện ngữ cảnh. Mỗi câu: phát câu hỏi, 3 s, bíp, trả lời 15 / 15 / 30 s.
   - Câu 8–10: hiện tài liệu 45 s. Mỗi câu: phát câu hỏi, 3 s, bíp, trả lời 15 / 15 / 30 s. Câu 10 phát câu hỏi hai lần.
   - Câu 11: hiện câu hỏi, chuẩn bị 45 s, bíp, trả lời 60 s.
   - Có đồng hồ đếm ngược, nhãn "Chuẩn bị" hoặc "Trả lời", và đèn mic chỉ sáng trong cửa sổ trả lời.
4. **Thi (video tự do), cập nhật theo yêu cầu ngày 24/11:** video đề của bạn có lẫn phần trả lời mẫu và phần giáo viên chữa bài, nên app không phát liền một mạch mà chỉ phát những đoạn đề đã đánh dấu. Mỗi câu chạy như sau:
   - Phát các đoạn đề của câu đó (đọc đề, xem ảnh, nghe câu hỏi). Mic đóng.
   - Nếu `prep_s > 0`: dừng video, hiện đồng hồ "Chuẩn bị" do app đếm. Nếu video đã có sẵn thời gian chuẩn bị nằm trong đoạn đề thì đặt `prep_s = 0`.
   - App bíp, dừng video ở khung hình cuối của đề (đề vẫn hiện trên màn hình), hiện đồng hồ "Trả lời" đếm ngược `resp_s` lớn, rõ, và mở mic.
   - Hết giờ: đóng mic, rồi **nhảy thẳng** tới đoạn đề của câu kế tiếp. Phần trả lời mẫu và phần giáo viên chữa bài bị bỏ qua hoàn toàn.
   - Người học không tua được trong lúc thi. Có nút tạm dừng khẩn cấp; bấm nó thì câu đang ghi bị hủy và làm lại từ đầu câu đó.
5. **Đánh dấu mốc (làm một lần cho mỗi video):** xem video với thanh tua và phím tắt:
   - Phím `1`–`9`, `0` (câu 10) và `-` (câu 11) chọn câu đang đánh dấu.
   - `[` và `]` đánh dấu bắt đầu và kết thúc một **đoạn đề** cần phát. Một câu có thể có nhiều đoạn, ví dụ câu 10 nghe câu hỏi hai lần, hay câu 8–10 có đoạn đọc tài liệu.
   - `A` / `Shift+A` đánh dấu bắt đầu và kết thúc phần **trả lời mẫu**; `T` / `Shift+T` cho phần **giáo viên chữa**. Phần nào không đánh dấu là đoạn đề thì đều bị bỏ qua khi thi. Đánh dấu thêm hai loại này chỉ để xem lại sau khi thi.
   - `←` / `→` tua 1 giây, `,` / `.` tua 0,1 giây cho chính xác.
   - Có ô dán text đề cho từng câu (không bắt buộc), và chọn `prep_s` / `resp_s` (mặc định lấy theo bảng mục 3).
   - Nút **Xem thử** phát bản đã cắt, có đồng hồ nhưng không ghi âm, để bạn kiểm tra mốc trước khi lưu thành `<video>.timing.json`.
6. **Kết thúc:** tóm tắt 11 câu kèm thời lượng từng file, có nút nghe lại từng câu. Với chế độ video, mỗi câu còn có nút **"Xem trả lời mẫu"** và **"Xem giáo viên chữa"**, phát đúng đoạn đã đánh dấu. Cách này giúp bạn tự so bài của mình ngay sau khi thi, và chỉ có sau khi đã nộp bài.

## 2. Ghi âm và cách giữ đúng ±0,2 s, mic đóng khi phát đề

- Gọi `getUserMedia` một lần với `echoCancellation`, `noiseSuppression` và `autoGainControl` đều `false`. SPEC 7.1 không cho khử nhiễu trên luồng dùng để đo.
- Tạo `AudioContext({sampleRate: 16000})` để trình duyệt tự resample về 16 kHz. Nếu trình duyệt không hỗ trợ, AudioWorklet tự resample. Tôi sẽ kiểm tra lại hành vi này trên tài liệu MDN/Chromium trước khi code.
- **AudioWorklet** chỉ giữ mẫu âm thanh khi có lệnh "mở cửa sổ". Mỗi câu nó dừng đúng khi đủ `resp_s × 16000` mẫu, nên độ dài file do số mẫu quyết định, không phụ thuộc vào timer JavaScript. Cửa sổ bắt đầu ngay sau tiếng bíp.
- **Mic đóng:** ngoài cửa sổ trả lời, track mic đặt `enabled = false` (trình duyệt chỉ đưa ra im lặng) và worklet bỏ mọi mẫu. Tôi không gọi lại `getUserMedia` cho từng câu, vì mỗi lần mở mic mất vài trăm ms, dễ vượt sai số ±0,2 s. Đèn ghi âm của trình duyệt có thể vẫn sáng vì stream còn giữ; trên UI có đèn riêng báo trạng thái thật.
- Ở chế độ video, video luôn **dừng** trong lúc ghi âm, nên tiếng loa không lọt vào mic. Cửa sổ trả lời do app đếm và cắt theo số mẫu `resp_s × 16000`, giống chế độ gói đề, nên không phụ thuộc vào độ chính xác khi tua video. Video chỉ cần chính xác ở mốc kết thúc mỗi đoạn đề, nơi app dùng `requestVideoFrameCallback` để dừng đúng khung hình, sai lệch khoảng một khung hình.

### Định dạng `<video>.timing.json` (mở rộng SPEC 6.2)

```json
{
  "video": "de-thi-03.mp4",
  "title": "Đề 03 (có chữa bài)",
  "items": [
    {"q": 1, "task": "read_aloud",
     "play": [[12.0, 71.5]],
     "prep_s": 0, "resp_s": 45,
     "sample_answer": [[71.5, 118.0]], "teacher_review": [[118.0, 205.3]],
     "text": {"reference_text": "…"}},
    {"q": 10, "task": "respond_info",
     "play": [[1501.2, 1512.0], [1512.0, 1522.4]],
     "prep_s": 3, "resp_s": 30}
  ]
}
```

- `play`: các đoạn đề cần phát (giây). Bắt buộc có, và không được chồng với `sample_answer` hay `teacher_review`.
- `sample_answer`, `teacher_review`: không bắt buộc, chỉ dùng cho màn hình xem lại.
- `text`: không bắt buộc. Không có text đề thì bằng chứng nội dung ở Giai đoạn 2 sẽ yếu hơn, và báo cáo phải ghi rõ (SPEC 6.2).
- Ghi xong mỗi câu: trình duyệt đóng gói WAV PCM 16-bit mono 16 kHz rồi upload ngay. Server kiểm tra header (16 kHz, mono, 16-bit) và thời lượng. Nếu lệch quá 0,2 s, server ghi cờ `duration_mismatch` chứ không vứt file.
- Tiếng bíp tạo bằng `OscillatorNode` (1 kHz, 0,4 s), không cần file âm thanh.

## 3. File sẽ tạo hoặc sửa

```
src/toeic_grader/
  web/
    server.py            # FastAPI app; uvicorn bind 127.0.0.1; middleware kiểm tra Origin/Host
    api.py               # REST: exams, sessions, upload item, finish, delete
    static/
      index.html         # trang chủ
      mic-check.html
      exam.html          # thi gói đề
      video-exam.html    # thi video tự do
      marker.html        # đánh dấu mốc
      css/app.css
      js/recorder.js     # getUserMedia + AudioContext 16 kHz + điều khiển worklet + đóng gói WAV
      js/recorder-worklet.js
      js/beep.js
      js/exam-runner.js  # máy trạng thái theo mục 3 (prep → beep → record → next)
      js/video-runner.js
      js/marker.js
      js/api.js
  exams/
    manifest.py          # nạp + validate gói đề (jsonschema + kiểm tra ngữ nghĩa)
    timing.py            # nạp + validate <video>.timing.json
    timings.py           # bảng thời gian chuẩn của mục 3 (nguồn duy nhất cho cả server và UI)
  sessions.py            # tạo session, lưu WAV, cập nhật DB, xóa session (DB + thư mục)
  audio/wav.py           # đọc header WAV, tính thời lượng (thư viện chuẩn `wave`)
  cli/app.py             # thêm `serve` (mở trình duyệt), `validate-test <dir>`, `session-info <id>`
  db/migrations/0002_recording.sql   # thêm cột beep_at_s, window_start/end_s, sample_count, flags
schemas/
  manifest.schema.json   # Draft 2020-12, theo SPEC 6.1
  timing.schema.json     # theo SPEC 6.2
exams/mock-001/          # đề mẫu tự soạn (xem mục 5)
tests/
  test_manifest.py, test_timing.py, test_wav.py, test_api.py, test_sessions.py,
  test_validate_cli.py, test_security.py
  e2e/test_exam_flow.py  # Playwright + Chromium, mic giả
```

Lệnh mới: `uv run toeic-app serve` (mở `http://127.0.0.1:8765`) và `uv run toeic-app validate-test exams/mock-001`.

## 4. `validate-test` kiểm tra gì

- Manifest đúng `manifest.schema.json`.
- Có đủ 11 câu, `q` từ 1 đến 11 không trùng, `task` khớp với `q` theo mục 3.
- `prep_s` và `resp_s` đúng bảng mục 3. Nếu lệch, báo lỗi; thêm `--allow-custom-timing` để chấp nhận đề luyện có thời gian khác.
- Mọi file media được nhắc tới đều tồn tại và nằm trong thư mục đề (chặn `../`).
- Câu 8–10 có `expected_facts`, câu 3–4 có `scene_notes`. Thiếu thì chỉ cảnh báo, vì Giai đoạn 2 mới dùng.
- Với file timing:
  - Đủ 11 câu.
  - Mọi mốc nằm trong độ dài video (đọc bằng ffprobe nếu có, nếu không thì bỏ qua bước này và in cảnh báo).
  - Các đoạn `play` tăng dần theo thời gian và không chồng lên `sample_answer` hay `teacher_review`.
  - `resp_s` đúng bảng mục 3, trừ khi chạy với `--allow-custom-timing`.
- In lỗi bằng tiếng Việt, kèm đường dẫn JSON tới chỗ sai. Có lỗi thì exit code 1.

## 5. Đề mẫu `exams/mock-001`

Tôi tự soạn toàn bộ, không lấy gì từ đề ETS:
- 2 đoạn đọc 40–60 từ, mỗi đoạn có một câu phức, một danh sách ba mục và một từ chuyển ý, kèm `phrase_breaks`.
- Ảnh câu 3–4: tranh minh họa đơn giản do tôi vẽ bằng code (SVG chuyển sang PNG), kèm `scene_notes`. Đây không phải ảnh chụp thật; bạn có thể thay bằng ảnh của mình.
- Tài liệu câu 8–10: một lịch hội thảo dạng ảnh PNG kèm `document_data` và `expected_facts`; câu 10 có một câu hỏi tiền đề sai (`false_premise`).
- **Âm thanh câu hỏi:** đề mẫu không kèm file mp3. Nếu một câu không có `question_audio`, UI đọc `question_text` bằng giọng en-US có sẵn của Windows qua Web Speech API (`speechSynthesis`). Mic vẫn đóng trong lúc đọc. Có file mp3 thì luôn dùng file.

## 6. Bảo mật và dữ liệu (SPEC 14.2)

- Uvicorn chỉ bind `127.0.0.1`, lấy từ config đã validate ở Giai đoạn 0.
- Middleware từ chối request có `Origin` khác `http://127.0.0.1:<port>`, và từ chối `Host` lạ để chặn DNS rebinding.
- Đường dẫn media và session được kiểm tra để không thoát khỏi thư mục cho phép.
- Upload tối đa khoảng 3 MB mỗi câu (60 s × 32 KB/s ≈ 1,9 MB).
- Nút xóa session xóa cả bản ghi DB lẫn thư mục audio, có hộp xác nhận.
- Không ghi đường dẫn audio hay nội dung đề vào log ở mức INFO.

## 7. Thư viện mới (kiểm tra trên PyPI ngày 24/11/2026)

| Gói | Phiên bản | Giấy phép | Dùng cho |
|---|---|---|---|
| fastapi | 0.165.0 | MIT | backend |
| uvicorn | 0.54.0 | BSD-3-Clause | server (bản thường, không cài `[standard]`) |
| python-multipart | 0.0.34 | Apache-2.0 | nhận upload WAV |
| jsonschema | 4.26.0 | MIT | validate manifest/timing |
| httpx (dev) | 0.28.1 | BSD-3-Clause | `TestClient` của FastAPI |
| playwright (dev) | 1.65.2 | Apache-2.0 | test e2e trên Chromium |
| pillow (dev, chỉ để vẽ ảnh đề mẫu) | 13.0.0 | MIT-CMU | tạo PNG cho mock-001 |

Phía trình duyệt không có thư viện nào. Trước khi code, tôi sẽ đọc tài liệu chính thức của FastAPI (`UploadFile`, middleware, `StaticFiles`) và của Web Audio (`AudioWorklet`, `AudioContext` sampleRate), rồi ghi phiên bản đã dùng vào `LICENSES.md`.

## 8. Cách kiểm thử

**Tự động (tôi chạy trên Linux/Chromium):**
- Unit test: validate manifest (đề mẫu hợp lệ; thiếu câu, `task` sai, thời gian sai, media thiếu hoặc `../` đều bị bắt), timing.json, đọc WAV, bảng thời gian mục 3.
- API: tạo session, upload WAV đúng/sai định dạng, thời lượng lệch thì có cờ, xóa session xóa cả thư mục, request có `Origin` lạ bị chặn 403.
- **E2E:** Playwright mở Chromium với mic giả (`--use-fake-device-for-media-stream`, `--use-file-for-fake-audio-capture=<wav>`) và chạy một đề rút gọn (thời gian ngắn, bật bằng `--allow-custom-timing`) qua đủ 11 câu. Test kiểm tra:
  - 11 file WAV đều 16 kHz mono, và thời lượng khớp `resp_s` ±0,2 s.
  - Track mic `enabled = false` và worklet không ghi gì trong lúc phát đề hoặc chuẩn bị (test đọc trạng thái do trang ghi lại theo thời gian).
- **E2E video:** tôi tự tạo một video thử ngắn bằng ffmpeg, gồm các đoạn "đề", "trả lời mẫu" và "chữa bài" có màu và tiếng khác nhau, kèm file timing. Test kiểm tra:
  - Khi thi, đoạn trả lời mẫu và đoạn chữa bài không bao giờ được phát (theo dõi `currentTime`).
  - Video đứng yên trong lúc ghi âm.
  - Đồng hồ đếm ngược hiện đúng.
  - Nút "Xem trả lời mẫu" phát đúng đoạn sau khi thi xong.
- Chạy thêm một lượt đề mẫu đầy đủ thời gian thật (khoảng 20 phút) trước khi báo xong.

**Bạn cần làm trên Windows:** tiêu chí 1 yêu cầu thi trên Chrome hoặc Edge của Windows với mic thật, nên phải do bạn chạy. Tôi sẽ viết sẵn checklist ngắn trong README: chạy `uv run toeic-app serve`, làm bài mock-001, rồi chạy `uv run toeic-app session-info <id>` để in bảng thời lượng 11 file so với cửa sổ trả lời.

## 9. Cần bạn trả lời

0. Chế độ video ở mục 1.4–1.6 (chỉ phát đoạn đề, app đếm giờ và ghi âm, bỏ qua trả lời mẫu và phần chữa bài, xem lại chúng sau khi thi) đã đúng ý bạn chưa? Nếu được, bạn gửi giúp một video mẫu để tôi thử phím tắt đánh dấu mốc. Bạn có thể gửi sau, vì video thử tự tạo đủ để test.
1. Đọc câu hỏi bằng giọng có sẵn của Windows khi đề không có file mp3 (mục 5): đồng ý không?
2. Thêm 3 gói dev mới (httpx, playwright, pillow) chỉ dùng để test và tạo đề mẫu, không phát hành kèm app: đồng ý không?
