# TOEIC Speaking Grader

Ứng dụng luyện thi TOEIC Speaking chạy trên laptop không có GPU. Laptop ghi âm và trích bằng chứng
(transcript, độ trôi chảy, ngữ điệu); Claude chấm theo rubric qua MCP (Claude Desktop) hoặc qua API.
Đặc tả đầy đủ: [docs/SPEC.md](docs/SPEC.md).

> Điểm do app đưa ra là ước tính luyện tập, chưa hiệu chỉnh, không phải điểm ETS.

## Trạng thái

| Giai đoạn | Nội dung | Trạng thái |
|---|---|---|
| 0 | Khung dự án | xong |
| 1 | Thi và ghi âm | xong (bạn nghiệm thu với mic thật ngày 24/11/2026) |
| 2 | Pipeline bằng chứng | xong phần code và test; chờ bạn nghiệm thu, đo WER để chốt model |
| 2b | Nhập video đề (upload, YouTube, gợi ý mốc) | xong phần code và test; chờ bạn thử với video và link YouTube thật |
| 3 | MCP server | chưa làm |
| 4 | Chế độ API và báo cáo | chưa làm |
| 5 | Tùy chọn | chưa làm |

## Cài đặt và chạy

Cần [uv](https://docs.astral.sh/uv/) (uv tự tải Python 3.12 nếu máy chưa có) và Chrome hoặc Edge.

```bash
uv sync
uv run toeic-app init     # tạo thư mục dữ liệu, cơ sở dữ liệu và chép đề mẫu mock-001
uv run toeic-app models download   # tải trước model Whisper small (~486 MB), chỉ cần một lần
uv run toeic-app serve    # mở http://127.0.0.1:8765 trong trình duyệt
```

Muốn dán link YouTube để thêm video đề thì cài thêm nhóm tùy chọn (yt-dlp và trình chạy JavaScript deno):
`uv sync --extra youtube`. Lưu ý:

- Từ đó trở đi, **mỗi lần chạy `uv sync` đều phải kèm `--extra youtube`**. `uv sync` không kèm nó sẽ gỡ
  yt-dlp và deno ra, nút "Tải từ YouTube" báo chưa cài. (`uv run ...` không gỡ gì nên vẫn dùng bình thường.)
- Tắt server trước khi chạy `uv sync`. Gặp lỗi `failed to remove file ... toeic-app.exe ... (os error 32)`
  nghĩa là đang có một server khác chạy (ở cửa sổ khác hoặc do một phiên Claude mở): mở thẳng
  `http://127.0.0.1:8765` để dùng server đó, hoặc bấm Ctrl+C ở cửa sổ đang chạy nó rồi chạy lại lệnh.

Trong app:
1. **Kiểm tra mic** (bắt buộc trước lần thi đầu của mỗi phiên trình duyệt).
2. **Làm bài**: 11 câu chạy liên tục theo đúng thời gian thi thật (SPEC mục 3).
3. **Xem lại**: nghe lại từng câu, xem transcript máy nghe được và vài chỉ số (thời gian bắt đầu nói,
   tốc độ nói, số lần ngừng dài, từ đệm, độ khớp đề ở câu 1–2, số thông tin đúng ở câu 8–10).
   Từ tô vàng là từ máy nghe không chắc (độ tin cậy dưới `[asr] low_conf_p`, mặc định 0,5), thường do
   phát âm chưa rõ, nói nhỏ hoặc ồn. Máy không được xem đề khi chép lời, nên transcript là những gì máy
   nghe thấy, không bị sửa theo đề; nhưng một từ phát âm lệch vẫn được viết thành từ tiếng Anh gần nhất.
   Bấm vào một từ để nghe lại đúng chỗ đó.

Bản ghi nằm ở `<thư mục dữ liệu>/sessions/<mã bài>/audio/`. Nút "Xóa" ở trang chủ xóa cả bản ghi lẫn
dữ liệu trong cơ sở dữ liệu.

### Ghi âm hoạt động thế nào

- Mic chỉ bật trong cửa sổ trả lời; lúc phát đề, đọc câu hỏi hay chuẩn bị, mic bị tắt.
- File chính `q<n>.wav` (16 kHz, mono, 16-bit) dài **đúng** thời gian trả lời, vì app cắt theo số mẫu
  âm thanh chứ không theo đồng hồ JavaScript. Như thi thật, những gì nói sau khi hết giờ không nằm
  trong file chính.
- Sau khi hết giờ, app **ghi thêm 2 giây** vào file riêng `q<n>_tail.wav` (chỉnh bằng
  `[recording] grace_s`). Nếu trong đó có tiếng nói, câu được gắn cờ `overrun` kèm số giây, để bước
  chấm biết bạn chưa nói xong. Phần ghi thêm không được chấm và không được chép lời.
- Cửa sổ trả lời chỉ mở khi mic hết nghe tiếng bíp (tối đa 0,6 s), nên đuôi tiếng bíp không lọt vào
  file. Đồng hồ "Trả lời" chạy theo số mẫu âm thanh đã thu, nên luôn khớp với file.
- Màn hình được giữ sáng khi thi. Nếu bạn chuyển tab hay thu nhỏ trình duyệt, app hiện cảnh báo đỏ, vì
  trình duyệt có thể làm chậm đồng hồ và ghi âm của tab bị ẩn.
- Nếu một câu bị trình duyệt thu thiếu quá 0,2 s hoặc bị giật nhiều, ngay sau câu đó app hỏi có muốn
  làm lại câu này không.
- Câu hỏi không có file mp3 thì được đọc bằng giọng en-US cài trên máy (Web Speech API), ưu tiên giọng
  offline. Nếu giọng đọc không chạy, app hiện chữ câu hỏi trên màn hình.

### Thử độ ổn định ghi âm

Trang chủ → **Thử độ ổn định ghi âm**: ghi liên tục 1 hoặc 5 phút rồi đếm số chỗ bị giật và số giây bị
thu thiếu, để so ba cách ghi trên chính máy bạn. Nên thử trong lúc máy đang chạy nặng. Bấm "Dùng khi
thi" để chọn cách ghi cho các bài sau.

## Phân tích bài làm (Giai đoạn 2)

Ghi xong câu nào, app phân tích câu đó ở nền (đổi bằng `[pipeline] run = "after_submit"` nếu muốn chờ
nộp bài). Mọi bước chạy trên CPU, không gửi âm thanh đi đâu. Kết quả là
`<thư mục dữ liệu>/sessions/<mã bài>/evidence/q<n>.json`: chất lượng tín hiệu, mốc thời gian,
transcript từng từ, độ trôi chảy, ngữ điệu, phát âm (gián tiếp) và đối chiếu nội dung. Mỗi chỉ số có
đơn vị và cách tính trong `metric_definitions`; mọi ngưỡng là **ngưỡng tạm, chưa hiệu chỉnh**.

```bash
uv run toeic-app analyze <mã bài>          # phân tích lại cả bài, in thời gian từng bước
uv run toeic-app analyze <mã bài> --q 3    # chỉ câu 3
uv run toeic-app asr-eval <thư mục>        # đo WER của small và small.en trên giọng bạn
```

`asr-eval` cần các cặp `x.wav` (16 kHz mono) + `x.txt` (lời bạn **thật sự nói**, chép nguyên văn).
Tên file bắt đầu bằng `A_` (đọc to), `B_` (nói tự do) hoặc `C_` (nói tiếng Việt / lẫn Việt–Anh, chỉ để
kiểm tra cờ ngôn ngữ). Xem `docs/PLAN_PHASE_2.md` mục 8.

### Hiệu năng đo trên máy bạn (25/11/2026)

Bài `20261124-113420-54e548` (11 câu, đúng 330 s audio), `scripts/bench_pipeline.py`:

| Mục | Số đo |
|---|---|
| Máy | Intel Core Ultra 7 255H (16 nhân), RAM 31,4 GB, Windows 11, Python 3.12.14 |
| Model | faster-whisper `small`, INT8, CPU, `cpu_threads` = 14 |
| Nạp model | 2,7 s |
| ASR (11 câu) | 41,8 s |
| Ngữ điệu (pyin) | 10,2 s |
| Các bước khác (đọc file, lọc, VAD, tín hiệu, trôi chảy) | dưới 0,5 s |
| Tổng | 55,5 s, tức 0,17 lần thời lượng audio |
| Từng câu | 2,9 s (câu 15 s) đến 7,8 s (câu 60 s) |
| RAM đỉnh của tiến trình | 1.111 MB |

Phân tích một câu xong trong vài giây sau khi ghi, nên khi nộp bài thì gần như cả 11 câu đã có kết quả.
Tiến trình phân tích chạy ở mức ưu tiên thấp và dùng số nhân trừ 2.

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

### Thêm video đề (upload hoặc YouTube)

Trang chủ → thẻ **Thêm đề video**:
- **Từ máy tính:** chọn hoặc kéo thả file `.mp4`, `.m4v`, `.webm`, `.mov`, `.mkv` (tối đa
  `[import] max_upload_mb`, mặc định 4096 MB). File `.mov`/`.mkv` được đóng gói lại thành `.mp4` mà không
  chuyển mã, nên chỉ nhận khi là H.264 + AAC/MP3.
- **Từ YouTube:** dán link một video (không nhận playlist hay kênh). "Nhanh" lấy bản 360p có sẵn hình và
  tiếng; "Nét" tải hình (tối đa 1080p) và tiếng riêng rồi ghép trên máy, lỗi thì tự quay về 360p. Video
  giới hạn tuổi hoặc bị YouTube hỏi "không phải bot" thì chọn trình duyệt đã đăng nhập ở "Tùy chọn nâng
  cao" (nên thử Firefox; Chrome/Edge trên Windows thường không đọc được cookie). Cookie chỉ đưa cho
  yt-dlp, không được lưu hay ghi log. **Điều khoản YouTube không cho phép tải video về** nếu YouTube
  không cho phép rõ ràng hoặc chủ video không đồng ý; chỉ tải video bạn có quyền dùng, để luyện riêng.
- yt-dlp hỏng theo YouTube vài tuần một lần. Tải lỗi thì cập nhật bằng
  `uv sync --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs` (tắt server trước;
  giữ nguyên `--extra youtube`, thiếu nó thì lệnh sẽ gỡ yt-dlp thay vì cập nhật).

App kiểm tra video (có hình và tiếng, dài 10 giây đến `[import] max_minutes` phút, codec trình duyệt phát
được: H.264, VP9, AV1; HEVC bị từ chối vì app không chuyển mã), lưu vào `exams/<tên>/<tên>.mp4` kèm
`source.json` (nguồn, ngày thêm, phiên bản công cụ), rồi mở thẳng màn hình đánh dấu mốc.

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

| `P` | lúc **đồng hồ chuẩn bị** trong video bắt đầu chạy (nằm trong đoạn đề cuối của câu) |
| `R` (câu 8) | lúc **đồng hồ đọc tài liệu** trong video bắt đầu chạy |

**Video bị cắt bớt phần đếm giờ** (người làm mẫu nói sớm nên video chuyển câu sớm): bấm `P` ở lúc đồng
hồ chuẩn bị trong video bắt đầu. Khi thi, app hiện đồng hồ của mình từ lúc đó; hết đoạn đề, video dừng
hình và app đếm tiếp phần còn thiếu, nên luôn đủ giờ chuẩn (45 s hoặc 3 s). Màn hình đánh dấu hiện ví
dụ "Video có 20,0 s chuẩn bị (chuẩn 45 s) → app bù 25,0 s". Video dài hơn chuẩn thì app dừng video sớm.
Câu không có `P` thì app đếm đủ giờ chuẩn bị sau đoạn đề. File mốc cũ có `prep_s = 0` vẫn chạy như trước.

**Gợi ý mốc tự động:** nút "Gợi ý mốc từ tiếng bíp" trên màn hình đánh dấu nghe toàn bộ tiếng video,
tìm tiếng bíp dùng nhiều nhất (bíp báo bắt đầu trả lời, và bíp bắt đầu chuẩn bị nếu có), rồi khớp với
lịch 11 câu chuẩn để điền đoạn đề, mốc `P`/`R` và trả lời mẫu. Đây chỉ là bản nháp, chưa lưu: xem "Ghi
chú từng câu", kiểm tra lại từng câu rồi mới bấm Lưu. Câu không thấy tiếng bíp được để trống để đánh
dấu tay; app không đoán. Hai câu cùng thời gian trả lời (ví dụ câu 5 và 6) mà mất một tiếng bíp thì có
thể bị lệch một câu, nên app nhắc kiểm tra các câu bên cạnh. Phần text, ảnh và giáo viên chữa bạn đã
làm tay được giữ nguyên.

Có video (thường là video quay từ phần mềm thi thử) dùng hai tiếng bíp hơi khác nhau: một tiếng khi
đồng hồ bắt đầu chạy, một tiếng khi hết giờ. App nhận ra kiểu này, ghép từng cặp thành một khoảng giờ
(chuẩn bị, đọc tài liệu, trả lời) rồi khớp với lịch theo độ dài từng khoảng. Dòng đầu phần gợi ý khi đó
ghi cả hai tần số.

**Tách đề tự động:** khi đã có mốc, nút "Tách đề" làm một lượt cho cả 11 câu:
- chụp ảnh tranh câu 3–4 (giữa giờ chuẩn bị) và ảnh tài liệu câu 8 (giữa giờ đọc tài liệu);
- chép lời câu hỏi câu 5–11 (bỏ câu nhắc "Begin preparing now");
- chép lời trả lời mẫu; với câu 1–2, lời giáo viên đọc mẫu cũng được dùng làm đoạn văn.

Ô nào bạn đã điền thì giữ nguyên. App không đọc chữ trên ảnh (không dùng OCR), nên video không có giáo
viên đọc mẫu thì đoạn văn câu 1–2 phải gõ tay. Bảng tách đề cho xem nhanh từng câu; bấm "Câu n" để sửa,
rồi bấm Lưu. Chữ do máy nghe nên là bản nháp, cần đọc lại.

**Che đồng hồ của video:** bấm "Vẽ khung che đồng hồ video" rồi kéo chuột lên chỗ đồng hồ in trong
video. Khi thi, app phủ đồng hồ của chính nó lên đúng chỗ đó.

**Tạo đề từ video** (mọi thứ nằm trong thư mục đề của bạn, không đi đâu khác):
- "Chụp khung hình": lưu khung đang xem làm ảnh tranh câu 3–4 hoặc ảnh tài liệu câu 8.
- "Chép lời đoạn đề (nháp)" và "Chép lời trả lời mẫu": Whisper trên máy chép lời các đoạn đã đánh dấu
  vào ô "Text đề". Đây là bản nháp do máy nghe, cần đọc và sửa lại. Lời trả lời mẫu hiện ở trang xem
  lại.
- "Xuất thành gói đề": tạo thư mục `<tên video>-pack/` (manifest.json, ảnh, file tiếng câu hỏi cắt từ
  video) để luyện lại như một gói đề, không cần video. Cần đủ đoạn văn câu 1–2, ảnh câu 3, 4, 8 và câu
  hỏi câu 5–11.

Bấm "Xem thử" để chạy bản đã cắt mà không ghi âm. Định dạng file: xem
`src/toeic_grader/schemas/timing.schema.json`, `docs/PLAN_PHASE_1.md` mục 2 và `docs/PLAN_PHASE_2.md`
mục 12.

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
- Video chỉ để luyện riêng trên máy bạn; app không chia sẻ video đi đâu.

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
uv run pytest                 # unit + API + e2e (e2e cần Chromium)
uv run pytest -m asr          # chạy model Whisper thật (tải model nếu chưa có)
uv run pytest -m slow -s      # thi trọn mock-001 theo thời gian thật trong Chromium (~11 phút)
uv run python scripts/bench_pipeline.py <mã bài>   # đo thời gian từng bước và RAM đỉnh
uv run python scripts/make_sample_assets.py   # vẽ lại ảnh đề mẫu (cần Pillow, dev)
```

Test e2e tìm Chromium ở `/opt/pw-browsers/chromium` hoặc biến `TOEIC_E2E_CHROMIUM`; không có thì bỏ qua.
Trên Windows có thể dùng luôn Chrome đã cài (PowerShell):
`$env:TOEIC_E2E_CHROMIUM = "C:\Program Files\Google\Chrome\Application\chrome.exe"`.
Video thử được tạo bằng `ffmpeg` nếu có, không thì bằng PyAV. Unit test không bao giờ tải model
Whisper (dùng bộ chép lời giả); chỉ test đánh dấu `asr` mới dùng model thật.

Cấu trúc:

```
src/toeic_grader/
  config.py, paths.py       cấu hình và thư mục
  db/                       SQLite + migration (db/migrations/NNNN_*.sql, không sửa file cũ)
  exams/                    bảng thời gian chuẩn, gói đề, file mốc video, tìm đề
  audio/wav.py              đọc WAV, ước lượng nói quá giờ lúc upload
  pipeline/                 phân tích: audio_io, signal, vad, asr, text, syllables, fluency,
                            intonation, align, pronunciation, content, evidence, runner, asr_eval
  exams/video_tools.py      chụp khung hình, tách tiếng video, xuất gói đề từ video
  sessions.py               tạo bài, lưu bản ghi, xóa bài
  web/                      FastAPI (api.py, security.py) + giao diện HTML/JS thuần (static/)
  schemas/                  JSON schema (manifest, timing, evidence)
  sample_exams/mock-001     đề mẫu tự soạn
  cli/                      toeic-app, toeic-mcp (GĐ 3), toeic-grade (GĐ 4)
tests/                      pytest; tests/e2e chạy Chromium với mic giả
```

## Giấy phép

Xem [LICENSES.md](LICENSES.md).
