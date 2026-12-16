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
| 3 | MCP server (Claude chấm bài) | xong phần code và test; chờ bạn thử chấm trong Claude Desktop |
| 4 | Chế độ API và báo cáo | chế độ API xong phần code và test (bước W6, cho cả Speaking và Writing); chưa chấm thử với API key thật; báo cáo riêng chưa làm |
| 5 | Tùy chọn: bộ cài Windows | xong bộ cài và smoke test trên máy bạn; chờ bạn thử trên một máy khác |
| 5-PA | Phát âm theo âm (model âm vị chạy trên máy) | PA0–PA4 xong: có trong phân tích, evidence gửi Claude và trang Xem lại; PA5 (hiệu chỉnh bằng bộ câu người Việt) chờ dữ liệu |
| 5 | Tùy chọn còn lại (MCP App, hiệu chỉnh bằng điểm thật) | chưa làm |
| UI | Giao diện theo GOV.UK Design System ([docs/luu-tru/PLAN_TASTE_UI.md](docs/luu-tru/PLAN_TASTE_UI.md)) | T0–T9 xong: mọi trang trừ màn thi; quy tắc trong [DESIGN.md](DESIGN.md), thư viện component ở `/styleguide.html` |
| 0.7 | Luyện câu lẻ và luyện nối nhiều đề, cân lại giao diện ([docs/luu-tru/PLAN_0_7_PRACTICE.md](docs/luu-tru/PLAN_0_7_PRACTICE.md)) | P1–P5 xong phần code và test; chờ bạn luyện thử với mic thật |
| 0.7.1 | Chấm tự động qua Claude Code từ trang Xem lại ([docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md](docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md) phần A) | Xong; đã chấm thật một bài Writing. Giao diện mới (phần D) để cho 0.8.0 |
| W | Luyện và chấm TOEIC Writing ([docs/luu-tru/PLAN_WRITING.md](docs/luu-tru/PLAN_WRITING.md)) | W0–W7 xong phần code và test: gói đề, màn thi, trang xem lại, chấm qua MCP và qua API, thêm đề từ Word, PDF, ảnh và video YouTube; chờ bạn thử chấm bằng API key thật và thêm đề từ một video thật |

## Cài bằng bộ cài Windows (cho người dùng)

File `TOEIC-Speaking-Setup-<phiên bản>.exe` (khoảng 650 MB) chứa sẵn mọi thứ: Python, các thư viện, model
Whisper `small` và đề mẫu. Máy không cần cài Python, uv hay ffmpeg, và chạy được không có mạng (trừ
nhập YouTube).

- **Máy cần:** Windows 10/11 64-bit, khoảng 1,5 GB trống, Chrome hoặc Edge (Edge có sẵn trong Windows).
- **Cài:** chạy file setup.
  - App cài vào `%LOCALAPPDATA%\Programs\TOEIC Speaking`, không cần quyền quản trị.
  - Nếu máy chưa có Microsoft Visual C++ Runtime 14.44 trở lên, trình cài chạy bộ cài chính thức của
    Microsoft (có sẵn trong file setup). Chỉ bước này hỏi quyền quản trị.
- **Cảnh báo SmartScreen:** file chưa ký số nên Windows có thể hiện "Windows protected your PC". Bấm
  **More info → Run anyway**.
- **Mở app:** bấm lối tắt **TOEIC Speaking** (Start menu hoặc màn hình). Một cửa sổ dòng lệnh thu nhỏ chạy
  ngầm và trình duyệt tự mở. Muốn tắt app thì đóng cửa sổ đó.
  - Bấm lối tắt lần nữa khi app đang chạy thì chỉ mở lại trình duyệt.
  - Nếu cổng 8765 bị chương trình khác chiếm, app tự chọn cổng khác.
- **Chấm bằng Claude:** vào **Cài đặt**, làm theo 4 bước của thẻ **Kết nối Claude Desktop** (mỗi bước
  có dấu xong/chưa):
  1. Cài và mở Claude Desktop một lần.
  2. Bấm **Kết nối**: app tìm file cấu hình của Claude Desktop (mọi bản cài đã biết), sao lưu rồi thêm
     server `toeic-speaking`.
  3. Thoát hẳn Claude Desktop (khay hệ thống → Quit) rồi mở lại.
  4. Bấm **Chép lời nhắn thử**, dán vào Claude. Khi Claude gọi được app, bước 3–4 chuyển sang "xong" và
     hiện giờ gọi gần nhất.
  - Thẻ **Dùng với Claude Code** có lệnh `claude mcp add …` điền sẵn đường dẫn để chép.
  - Thẻ **Dữ liệu và cấu hình nằm ở đâu** liệt kê thư mục dữ liệu, đề, bài đã làm, CSDL, mô hình, file
    `config.toml`, file cấu hình Claude Desktop và chỗ cất API key, mỗi dòng có nút **Chép** và **Mở thư
    mục**.
  - Tương đương bằng dòng lệnh: `toeic-app connect-claude`; `toeic-app config show` in các đường dẫn.
- **Gỡ:** Settings → Apps → TOEIC Speaking → Uninstall. Bài thi, bản ghi âm và điểm (trong
  `%LOCALAPPDATA%\toeic-grader`) vẫn được giữ; muốn xóa thì xóa thư mục đó.
- **Cài bản mới:** chạy file setup mới đè lên; dữ liệu giữ nguyên.
- **Chưa thử:** CPU rất cũ không có AVX2 và Windows 10 bản cũ (bộ cài chỉ mới được thử trên máy dựng).

### Dựng bộ cài (cho người phát triển)

Cần:
- Inno Setup 6 (`winget install JRSoftware.InnoSetup`).
- Model Whisper đã tải (`uv run toeic-app models download`).
- Model âm vị đã cài (`uv run toeic-app models phone --from <file đã hiệu chỉnh>`, xem mục Phát âm theo âm).
- Môi trường dev (`uv sync --extra youtube`).

```powershell
uv run python scripts/build_windows.py           # dựng dist\TOEIC-Speaking-Setup-<phiên bản>.exe
uv run python scripts/build_windows.py --smoke   # dựng rồi cài thử, chạy thử, gỡ ra
```

- **Bước dựng:**
  1. Chép bản Python 3.12 mà uv đang dùng (python-build-standalone).
  2. Cài đúng các gói trong `uv.lock`, gồm cả nhóm `youtube`, không cài nhóm dev.
  3. Chép model và giấy phép của từng gói vào `licenses\`.
  4. Kiểm tra import trong môi trường sạch.
  5. Tự tải bộ cài VC++ Runtime chính thức của Microsoft (lần đầu, có kiểm tra chữ ký số), rồi gọi
     Inno Setup.
- **Thời gian:** dựng mất khoảng 10 phút, phần lớn là nén.
- **Chạy thử bộ cài** (`scripts/smoke_windows.py`):
  - Cài im lặng vào một thư mục có dấu cách và dấu tiếng Việt.
  - Dùng môi trường không có uv/Python trên PATH, thư mục dữ liệu và thư mục Claude giả nằm trong
    thư mục thử.
  - Mở app hai lần, ghi hai câu bằng giọng đọc TTS của Windows, phân tích bằng model đi kèm.
  - Gọi MCP server qua stdio, thử `connect-claude`, rồi gỡ ra.
  - Script này không đụng tới dữ liệu và cấu hình Claude thật của bạn. Nó từ chối chạy nếu app đang được
    cài cho tài khoản Windows này.

## Chạy từ mã nguồn (cho người phát triển)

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

Trong app, thanh trên cùng có **Luyện thi · Đề thi · Bài đã làm · Cài đặt**. Cài đặt gồm kiểm tra
mic, thử độ ổn định ghi âm và kết nối Claude Desktop.

1. **Bắt đầu thi**: màn bắt đầu tự kiểm tra mic 3 giây khi hôm nay chưa kiểm tra (đạt thì vào thi luôn;
   chưa đạt thì báo lý do và có nút kiểm tra lại). Nếu tiếng dùng được nhưng nhỏ (dưới −35 dBFS khi nói)
   thì app nhắc nói to hơn hoặc tăng mic trong Windows, rồi đợi bạn bấm **Vẫn bắt đầu thi**. Trình duyệt
   chặn mic hay không tìm thấy mic thì app nói rõ cách sửa và có nút **Kiểm tra mic**. Trang **Cài đặt →
   Kiểm tra mic** vẫn có bản đầy đủ (ghi thử 5 giây rồi nghe lại).
2. **Làm bài**: màn thi trông như bài thi thật trên máy của ETS: một khung 16:9 giữa nền tối, thanh
   **Question N of 11**, đề ở giữa, ô đồng hồ **PREPARATION TIME / RESPONSE TIME 00:00:45** ở dưới; cỡ
   chữ theo khung nên màn nào trông cũng như nhau. Lúc thi không có chữ tiếng Việt hay nút nào trên màn:
   khi đang ghi âm có chấm đỏ cạnh RESPONSE TIME. **Thoát** ở góc (hoặc phím **Esc**) mở menu tạm dừng:
   Tiếp tục thi, Làm lại câu này (đề video) hoặc Thoát bài thi. 11 câu chạy liên tục theo đúng kết cấu
   và thời gian chuẩn (SPEC mục 3; câu 11 chuẩn bị 45 s, trả lời 60 s), không cần bấm gì:
   - Đề gói: trước mỗi phần (1–2, 3–4, 5–7, 8–10, 11) có màn **Directions** đọc to bằng giọng tiếng Anh
     của máy. Câu 5 đọc tình huống trước câu hỏi. Câu 8–10 chỉ nghe câu hỏi, không hiện chữ (trừ khi
     máy không có giọng tiếng Anh); câu 10 nghe hai lần. Hết bài hiện "End of the Speaking Test".
   - Đề video: video lấp đầy khung (thanh tiêu đề là của chính video) và tự có màn hướng dẫn. App phủ ô
     đồng hồ của mình lên chỗ video in đồng hồ (giữa, phía dưới, như các video kiểu ETS) từ lúc đếm
     ngược, nên khi video cho ít giờ hơn chuẩn (ví dụ câu 11 chỉ 30 s) đồng hồ vẫn chạy liền đủ 45 s. Đề
     có "che đồng hồ" (timer mask) thì dùng vùng đó. App đo độ to tiếng đề của mỗi video và hạ âm lượng
     video to xuống cùng một mức (khoảng −24 dBFS khi nói), tiếng bíp cũng theo mức đó.
3. **Xem lại**: đầu trang là điểm (khi đã chấm) và **3 việc nên luyện nhất**; chưa chấm thì có
   **Chấm tự động** (khi máy có Claude Code đã đăng nhập, xem mục Chấm tự động qua Claude Code) và hai cách
   chấm khác: **Chép lời nhắn** (lời nhắn đủ bước, ghi rõ server, mã bài và các tool, dán vào Claude
   Desktop hoặc Claude Code; bấm "Xem lời nhắn" để xem trước) và **Chấm ngay qua API** (tính phí). Dưới là 11 dòng gọn, mỗi dòng có điểm, tối đa hai nhãn cần chú ý
   và nút **Nghe**: bản ghi phát ở thanh cố định cuối màn hình, không cần mở dòng. Bấm dòng (hoặc Enter)
   để xem transcript máy nghe được và vài chỉ số (thời gian bắt đầu nói, tốc độ nói, mức nói nhỏ/vừa/to,
   số lần ngừng dài, từ đệm, độ khớp đề ở câu 1–2, số thông tin đúng ở câu 8–10); "Mở tất cả" mở cả 11
   câu.
   Từ tô vàng là từ máy nghe không chắc (độ tin cậy dưới `[asr] low_conf_p`, mặc định 0,5), thường do
   phát âm chưa rõ, nói nhỏ hoặc ồn. Máy không được xem đề khi chép lời, nên transcript là những gì máy
   nghe thấy, không bị sửa theo đề; nhưng một từ phát âm lệch vẫn được viết thành từ tiếng Anh gần nhất.
   Bấm vào một từ để nghe lại đúng chỗ đó.

Mọi trang dùng được bằng bàn phím: phím Tab đầu tiên hiện liên kết "Tới nội dung chính", ô đang chọn
luôn có viền, nút và ô bấm cao ít nhất 44 px, và trang không bị tràn ngang trên màn hình rộng 375 px.

Bản ghi nằm ở `<thư mục dữ liệu>/sessions/<mã bài>/audio/`. Nút "Xóa" ở trang chủ xóa cả bản ghi lẫn
dữ liệu trong cơ sở dữ liệu. Bài biến mất ngay và có 6 giây để bấm **Hoàn tác** trên thông báo ở cuối
màn hình; đóng thông báo, hết giờ hoặc rời trang thì mới xóa thật.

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

**Cài đặt** → **Thử độ ổn định**: ghi liên tục 1 hoặc 5 phút rồi đếm số chỗ bị giật và số giây bị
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
kiểm tra cờ ngôn ngữ). Xem `docs/luu-tru/PLAN_PHASE_2.md` mục 8.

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

Đo lại ngày 26/11/2026, sau khi thêm phát âm theo âm (cùng bài, cùng máy, ASR mất 46,2 s):
- **Model âm vị:** 15,2 s cho 11 câu.
- **Tổng:** 76,1 s, tức 0,23 lần thời lượng audio.
- **Từng câu:** 3,9 s đến 10,8 s.
- **RAM đỉnh:** 1.877 MB, vẫn dưới mức 2,5 GB của SPEC.

### Phát âm theo âm (Giai đoạn 5-PA)

Sau Whisper, app chạy model âm vị wav2vec2-xlsr-53-espeak (ONNX INT8, 356 MB, chạy trên máy, không gửi giọng
đi đâu).
- **Căn âm:** từng âm của các từ máy nghe được được căn vào đúng đoạn trong bản ghi. Phiên âm chuẩn lấy từ từ
  điển CMU. Không đoán: chữ số, từ lạ và từ đệm ghi là "không đo".
- **Âm có thể chưa chuẩn:** mỗi câu có tối đa 3 âm, kèm âm nghe được thay thế nếu rõ (ví dụ /ð/ nghe thành /z/)
  và xác suất là lỗi thật. Kết quả nằm ở `pronunciation.phone_level` trong evidence, nên Claude dùng được khi
  chấm.
- **Độ tin cậy** (đo trên speechocean762, người lớn đọc to, dữ liệu chưa dùng để hiệu chỉnh): khoảng 59 % số
  âm bị báo là lỗi thật, và máy bắt được khoảng 1/4 số lỗi. Vì vậy chỉ ghi "có thể", không có điểm phát âm
  riêng.
- **Không tính là lỗi:** các biến thể bình thường của tiếng Anh nói liền (/t/ lướt, nguyên âm đọc lướt…) và
  việc bỏ /r/ sau nguyên âm (giọng Anh–Anh).
- **Ở trang Xem lại:**
  - Từ có âm nghi sai được gạch chân bằng nét lượn sóng trong transcript.
  - Dòng của câu có nhãn "N âm nên nghe lại".
  - Mục **Âm có thể chưa chuẩn** ghi âm đúng, âm máy nghe giống, và một gợi ý cách sửa ngắn.
  - Nút **Nghe** phát đúng đoạn có âm đó.
  - Nút **Âm này đúng** ghi lại chỗ máy báo sai (bấm nhầm thì Hoàn tác). Các đánh dấu này lưu trong bảng
    `phone_feedback`, dùng để chỉnh ngưỡng cho giọng người Việt sau này.
- **Bản cài Windows (từ 0.5.0) có sẵn model**, không cần làm gì thêm.
- **Cài model khi chạy từ mã nguồn:**
  1. Chạy `scripts\pa0_run.ps1` để xuất model.
  2. Chạy `uv run toeic-app models phone --from "%LOCALAPPDATA%	oeic-grader\dev-cache\onnx\wav2vec2-xlsr-53-espeak-cv-ft\model.int8.onnx"`.

  App chỉ nhận đúng file đã hiệu chỉnh (so mã SHA-256). Nếu xuất lại ra file khác, phải chạy lại
  `scripts/pa2_calibrate.py`.
- **Khi không có model:** evidence ghi `phone_level.status = "unavailable"` kèm lý do, mọi phần khác chạy như
  cũ.
- **Tắt:** đặt `[pronunciation] enabled = false`.

## Chấm bằng Claude qua MCP (Giai đoạn 3)

App có một MCP server tên `toeic-speaking` (lệnh `toeic-mcp`). Khi đã kết nối, bạn mở Claude và nhắn
**"chấm bài thi gần nhất"**. Claude tự lấy bằng chứng từng câu, chấm theo rubric, lưu điểm vào app, rồi
trình bày kết quả bằng tiếng Việt. Chế độ này dùng gói Claude sẵn có của bạn, không tốn phí API.

- **Model:** bạn chọn ở ô chọn model của Claude (ví dụ Sonnet 5.5 hoặc Haiku 5.5), không phải trong app.
- **Dữ liệu gửi cho Claude:** chỉ chữ và số đo được (transcript, chỉ số), cùng ảnh đề câu 3–4 và 8–10.
  Bản ghi âm không rời khỏi máy; Claude không nghe được giọng.
- **Khoảng điểm 0–200 do app tính**, không phải Claude. Đây là ước tính luyện tập, không phải điểm ETS.
- Bài phải phân tích xong cả 11 câu mới chấm được. Claude trên web và điện thoại không kết nối được
  server chạy trên máy.
- Xem điểm: trang **Xem lại** của bài đó hiện điểm từng câu, nhận xét, bài mẫu gợi ý và khoảng điểm.
  Trang chủ ghi "Đã chấm". Claude cũng đọc được báo cáo Markdown ở resource
  `toeic://sessions/<mã bài>/report`.

### Kết nối (chọn một cách)

Trước tiên, tắt server web (`Ctrl+C`) rồi chạy một lần để cài gói `mcp` mới thêm:

```powershell
uv sync --extra youtube
```

**1. Claude Desktop, khai báo tay** (dùng luôn môi trường Python của dự án):

1. Trong Claude Desktop, mở Settings → Developer → Edit Config. App sẽ mở đúng file
   `claude_desktop_config.json`. Máy bạn có hai bản Claude Desktop, nên đừng tự đoán đường dẫn.
2. Thêm mục `toeic-speaking` vào `mcpServers` (giữ nguyên các server đang có, ví dụ `nhip`):

   ```json
   {
     "mcpServers": {
       "toeic-speaking": {
         "command": "uv",
         "args": ["--directory", "E:\\TOEIC_GRADER\\engine", "run", "--no-sync", "toeic-mcp"]
       }
     }
   }
   ```
3. Thoát hẳn Claude Desktop rồi mở lại. Trong khung chat, biểu tượng công cụ sẽ có `toeic-speaking`.

**2. File `.mcpb`** (cài một cú nhấp, Claude Desktop tự cài Python và các gói cần thiết):

```powershell
uv run python scripts/build_mcpb.py
```

Lệnh này tạo `dist\toeic-speaking.mcpb` (cần Node.js để đóng gói). Mở file đó bằng Claude Desktop rồi bấm
cài. Ô "Thư mục dữ liệu của app" để trống nếu bạn dùng thư mục mặc định. Bundle chỉ chứa phần MCP
(khoảng 85 KB) và chỉ cài `mcp`, `pydantic`, `jsonschema`, `platformdirs`, `numpy`, `av`, không cài
faster-whisper hay librosa.

**3. Claude Code:** trang **Cài đặt** có sẵn lệnh đúng cho bản đang chạy (nút **Chép lệnh**). Từ mã
nguồn có thể dùng:

```powershell
claude mcp add --scope user toeic-speaking -- uv --directory E:\TOEIC_GRADER\engine run --no-sync toeic-mcp
```

Kiểm tra bằng `claude mcp list` (phải thấy `toeic-speaking` … Connected). Mở Claude Code ở gốc repo gộp
thì không cần lệnh này: `.mcp.json` đã khai `toeic-speaking` với dữ liệu ở `du-lieu/noi-viet/`, cùng chỗ
bộ máy mà máy chủ Nhịp chạy (xem `../docs/agent/noi-viet.md`). Các cách trên dùng thư mục dữ liệu mặc định
của TOEIC Grader cũ cho tới khi gộp xong (G9).

Mỗi cách chỉ cần làm một lần. `--no-sync` để uv không cài lại gì mỗi lần Claude khởi động server; nếu
không có nó, uv có thể gặp `os error 32` khi server web đang chạy (xem mục YouTube bên dưới). Sau mỗi lần
cập nhật code có thêm thư viện, chạy lại `uv sync --extra youtube` như trên.

### Prompt, rubric và tool

- Bốn prompt, mỗi việc một prompt có đủ bước: `grade_session` (chấm Speaking), `grade_writing` (chấm
  Writing), `fill_writing_exam` (điền đề Writing từ tài liệu gốc), `mark_video_exam` (đánh dấu mốc đề
  video). Khi chọn prompt trong Claude Desktop, ô mã bài/mã đề có gợi ý sẵn các mã thật.
- Tham số điểm (`grade`, `summary`) khai báo đủ JSON Schema nên Claude biết trước các trường bắt buộc;
  điểm bị từ chối thì lỗi liệt kê từng dòng. Mỗi lần Claude gọi tool, app ghi giờ và tên tool (không ghi
  nội dung) vào `mcp_last_call.json` trong thư mục dữ liệu để trang Cài đặt báo kết nối chạy tốt.
- Prompt `grade_session`: chọn trong Claude để chấm một bài (bỏ trống mã bài thì chấm bài mới nhất).
  Nó nạp prompt chấm (`src/toeic_grader/prompts/grader_system.md`), quy trình và các quy tắc ưu tiên
  hơn skill `toeic-coach` nếu bạn bật cả skill đó (khoảng điểm luôn lấy từ app; phân vân giữa hai mức
  liền kề thì chọn mức thấp hơn, giống skill; không áp luật "lặp đề thì 1 điểm" cho câu 5–10).
  Prompt `grade_writing` có cùng mục quy tắc ưu tiên cho Writing.
- Rubric 5 dạng câu ở `src/toeic_grader/prompts/rubrics/`, do app tự diễn đạt lại theo hướng dẫn chấm
  của ETS (không chép nguyên văn).
- Tool chấm bài: `list_sessions`, `get_session_overview`, `get_item_evidence`, `get_rubric`,
  `get_grading_guide`, `submit_item_grade`, `submit_session_summary`, `get_learner_history`.
  `get_grading_guide(kind, session_id)` trả đúng văn bản prompt `grade_session` / `grade_writing`
  (kèm các câu đã chấm), để lời nhắn dán vào Claude Desktop cũng mang đủ quy tắc chấm.
- Tool tách đề video: `list_video_exams`, `get_video_exam_draft`, `get_video_frame` (khung hình lúc đề
  hiện trên màn hình), `save_exam_texts` (ghi chữ đề). Bạn có thể nhắn "điền chữ đề cho đề video còn
  thiếu": Claude đọc chữ trên khung hình rồi ghi vào file mốc.
- Tool đánh dấu mốc video: `suggest_video_marks` (bản nháp từ tiếng bíp, chưa lưu; kèm danh sách đồng hồ
  trong video ngắn hay dài hơn chuẩn) và `save_video_marks` (lưu đủ 11 câu, kiểm tra như nút Lưu; video
  đã có mốc chỉ bị thay khi gọi với `replace=true`, vẫn giữ chữ đề, ảnh và phần giáo viên chữa). Dùng khi
  video thiếu hoặc không có tiếng bíp: nhắn "đánh dấu mốc cho đề video ...", Claude xem khung hình
  (`get_video_frame` với `at_s`, chạy được cả khi video chưa có mốc), đọc đồng hồ trên màn hình để đặt
  mốc rồi lưu. Thời gian chuẩn bị và trả lời luôn theo chuẩn ETS; app tự bù hoặc cắt đồng hồ của video.
- Điểm sai quy định (ví dụ 4 điểm cho câu 5, thiếu điểm ngữ điệu ở câu 1) bị từ chối, kèm lời báo chỉ
  đúng trường sai để Claude sửa. Chấm lại một câu thì điểm cũ được giữ trong bảng `grade_history`, và
  tổng kết cũ bị xóa cho tới khi Claude gửi tổng kết mới.

### Quy đổi điểm (tạm thời)

Tổng điểm thô tối đa 41 (câu 1–2 mỗi câu hai điểm 0–3, câu 3–10 mỗi câu 0–3, câu 11 0–5). App quy đổi
tuyến tính sang 0–200, làm tròn điểm giữa ra bội số 10, rồi hiện dạng khoảng rộng 20 điểm (ví dụ
130–150). Cấp độ ETS lấy theo bảng 8 cấp Speaking trong
"TOEIC Speaking and Writing Score Descriptors" (ETS, 10/2024). Hàm nằm ở
`src/toeic_grader/grading/scale.py`, sẽ thay bằng hiệu chỉnh khi có điểm thi thật.

Bài luyện chỉ một phần đề (xem "Luyện câu" bên dưới) không có khoảng 0–200: chỉ có điểm từng câu và tổng
điểm thô trên số điểm tối đa của các câu đã làm.

### Thử bằng MCP Inspector

```powershell
npx @modelcontextprotocol/inspector uv --directory E:\TOEIC_GRADER\engine run --no-sync toeic-mcp
```

## Chấm tự động qua Claude Code (0.8)

Máy đã cài Claude Code và đăng nhập bằng gói Claude (Pro/Max) thì ở trang Xem lại bấm **Chấm tự động**:
app tự chạy `claude -p` ngầm, chấm từng câu, viết tổng kết rồi tải lại trang. Không cần dán lời nhắn, không
cần API key; mỗi lần chấm tính vào lượt dùng của gói như khi bạn tự dán.

- Claude nhận đúng những gì cách dán lời nhắn gửi: đề và bằng chứng bài nói dạng chữ và số (Speaking, bản
  ghi âm không gửi) hoặc đề, tranh và bài viết (Writing).
- App chỉ nạp MCP server của mình, chỉ cho phép các tool đọc bài và gửi điểm, không nạp hook hay plugin của
  bạn, không lưu bản ghi phiên chấm, và bỏ biến `ANTHROPIC_API_KEY` để không bao giờ tính phí API.
- Có thanh tiến độ và nút **Dừng**; quá 40 phút app tự dừng. Claude Code chưa cài, chưa đăng nhập hoặc đăng
  nhập bằng tài khoản API thì khối này chỉ nói cần làm gì, hai cách chấm cũ vẫn dùng được.

## Chấm qua Claude API (tính phí)

Cách này không cần mở Claude Desktop: app tự gọi Claude Messages API rồi hiện điểm ngay trong trang Xem
lại, cho cả bài Speaking và bài Writing. Cần API key của Anthropic (tạo ở console.anthropic.com);
Anthropic tính phí theo token vào tài khoản API của bạn. Chấm qua Claude Desktop vẫn giữ nguyên và không
tốn phí API.

1. Vào **Cài đặt**, thẻ **Chấm qua Claude API**: dán key rồi bấm **Lưu key**. Key được cất trong Windows
   Credential Manager (thư viện `keyring`), không ghi ra file; bấm **Xóa key** để gỡ.
2. Ở trang Xem lại của bài chưa chấm, bấm **Chấm ngay qua API**, chọn model, đọc dòng ghi thứ sẽ gửi đi,
   rồi bấm **Bắt đầu chấm**.

- **Gửi lên Anthropic:** prompt chấm và rubric, đề và ảnh đề, bài viết (Writing) hoặc bằng chứng bài nói
  dạng chữ và số (Speaking: transcript, chỉ số trôi chảy, ngữ điệu, phát âm). Bản ghi âm không được gửi.
  App không ghi nội dung bài vào log.
- **Model:** Haiku 5.5 (rẻ nhất), Sonnet 5.5 (mặc định, theo `[grading] model` trong `config.toml`) hoặc
  Opus 5.5 (kỹ nhất). Claude tự quyết định nghĩ bao lâu (adaptive thinking, mặc định của các model này).
- **Cách chấm:** mỗi câu một request, tối đa 3 request cùng lúc (`max_parallel_requests`). Kết quả phải qua
  đúng bộ kiểm tra như khi chấm bằng MCP; sai thì app gửi lại một lần kèm lỗi. Xong hết các câu thì app
  xin thêm phần tổng kết; khoảng 0–200 vẫn do app tính.
- **Lỗi mạng hay một câu bị lỗi:** câu đã chấm được giữ; bấm **Bắt đầu chấm** lần nữa để chấm phần còn
  thiếu. SDK tự thử lại khi gặp lỗi 429 và 5xx.
- **Chi phí:** số token và chi phí ước tính của từng request được ghi vào bảng `api_usage` (Speaking) và
  `writing_api_usage` (Writing) trong cơ sở dữ liệu; tổng chi phí của lượt chấm hiện ra khi xong. Giá dùng
  để ước tính (USD mỗi triệu token vào / ra): Haiku 5.5 0,10 / 0,50; Sonnet 5.5 2 / 10; Opus 5.5 4 / 20.

## Luyện câu lẻ và luyện nối nhiều đề (0.7)

Mục **Luyện câu** trên thanh điều hướng (hoặc nút "Luyện câu" ở mỗi đề trên trang chủ) mở trang chọn câu:

- Mỗi đề liệt kê câu theo phần (Speaking: Đọc to 1–2, Mô tả tranh 3–4, Trả lời câu hỏi 5–7, Thông tin
  8–10, Quan điểm 11; Writing: Viết câu theo tranh 1–5, Email 6–7, Bài luận 8). Đánh dấu từng câu hoặc
  bấm "Chọn cả phần"; "Luyện ngay" thi ngay một câu.
- Chọn ở nhiều đề thì cột bên phải là **Danh sách luyện**: đổi thứ tự bằng Lên/Xuống, xem tổng thời gian
  dự kiến, rồi bấm **Bắt đầu luyện**. App chạy lần lượt từng đề; xong hết thì mở trang "Đã luyện xong" có
  link xem lại từng bài.
- Màn thi giữ đúng thời gian ETS và màn Directions trước mỗi phần. Luyện câu 6–7 không kèm câu 5 vẫn
  nghe tình huống; luyện câu 9–10 không kèm câu 8 vẫn có 45 giây đọc tài liệu. Writing câu 1–5 khi luyện
  lẻ: 1 phút 36 giây mỗi câu.
- Mỗi đề trong danh sách là một bài riêng. Chấm như bài đủ đề (lời nhắn chép sang Claude, hoặc Claude
  API); Claude chỉ chấm các câu có trong bài.
- Địa chỉ trực tiếp: `/exam.html?exam=<mã đề>&q=3,11` (tương tự `video-exam.html`, `writing-exam.html`).

## Luyện TOEIC Writing (Giai đoạn W)

Đề Writing nằm chung danh sách đề ở trang chủ, nhãn **Writing**. App có sẵn một đề mẫu tự soạn
(`writing-001`). Màn thi làm theo cấu trúc trong Examinee Handbook của ETS:

- 8 câu, 58 phút tính giờ: câu 1–5 (viết một câu theo tranh, dùng hai từ cho sẵn) chung 8 phút; câu 6 và
  câu 7 (trả lời email) mỗi câu 10 phút; câu 8 (bài luận nêu ý kiến, thường từ 300 từ) 30 phút.
- Câu 1–5 đi qua lại bằng **Back** / **Next**. Bấm **Complete and Go to Next** thì app hỏi lại vì không quay
  về được nữa; hết giờ thì app tự chuyển phần. Đồng hồ ở góc trên bên phải, bấm **Hide Time** để ẩn.
- Như đề thật, ô soạn tắt kiểm tra chính tả và chặn phím tắt (Ctrl+C/V/X/Z/A…, chuột phải, kéo thả,
  dán từ ngoài). Dùng các nút **Copy, Cut, Paste, Undo, Redo**; bộ nhớ Copy của mỗi câu là riêng.
  Số từ hiện ở góc trên bên phải ô soạn.
- Bài tự lưu lên app 5 giây một lần, mỗi lần chuyển câu và khi đóng trang. Lỡ đóng trình duyệt thì phần
  đã viết vẫn còn; trang Xem lại có nút **Nộp bài với phần đã lưu**.

**Trang Xem lại** của bài Writing có đề, bài viết và các số app tự đo: số từ, số câu, thời gian làm
từng câu; câu 1–5 có dùng đủ hai từ không (nhận cả dạng khác của từ, ví dụ *read* → *reading*, *sit* →
*sat*) và có đúng một câu không; câu 8 đủ 300 từ chưa. Các số này chỉ để tham khảo: Claude kiểm lại khi chấm.

**Chấm:** bấm **Chấm bằng Claude** để chép lời nhắn `Chấm bài Writing <mã bài>`, rồi dán vào Claude
Desktop (đã kết nối MCP). Claude nhận đề, tranh câu 1–5 và bài viết, chấm theo thang ETS (câu 1–5 0–3,
câu 6–7 0–4, câu 8 0–5), viết nhận xét tiếng Việt, bài đã sửa lỗi và bài mẫu. Lỗi Claude trích ra được tô
đỏ lượn sóng trong bài viết ở trang Xem lại. Có API key thì bấm **Chấm ngay qua API** để chấm ngay trong
app (tính phí, xem mục Chấm qua Claude API).
- Tool MCP: `list_writing_sessions`, `get_writing_test`, `get_rubric` (thêm `write_sentence`,
  `respond_email`, `opinion_essay`), `submit_writing_grade`, `submit_writing_summary`; prompt
  `grade_writing`.
- **Khoảng điểm 0–200 do app tính** từ tổng thô tối đa 28, cùng cách ước tính tạm thời như Speaking
  (tuyến tính, khoảng rộng 20 điểm). ETS không công bố bảng quy đổi; đây là ước tính
  luyện tập, không phải điểm ETS. App không ghi cấp độ ETS cho Writing.
- Chấm lại một câu thì tổng kết cũ bị xóa cho tới khi Claude gửi tổng kết mới.

**Thêm đề Writing** (ô "Thêm đề Writing" ở trang chủ): kéo thả, chọn hoặc dán (Ctrl+V) file Word
(.docx), PDF hoặc ảnh chụp đề, nhiều file một lần. App đọc chữ và ảnh theo thứ tự trong file, đoán sẵn
8 câu (dòng "từ / từ" của câu 1–5, dòng Subject/Sent của email, bỏ From/To, câu hỏi cuối bài), rồi mở màn
**Xem & sửa đề Writing**:
- Mỗi câu một tab, sửa được mọi ô; tab còn thiếu có chấm vàng và danh sách "Đề chưa dùng được" chỉ rõ
  câu nào thiếu gì. Bên phải là tài liệu gốc để đối chiếu.
- Câu 1–5: chọn một ảnh của tài liệu, kéo chuột khoanh vùng tranh rồi bấm **Dùng vùng đã khoanh** (hoặc
  **Dùng cả ảnh**). Tranh cắt ra lưu thành `q1.png`…`q5.png` trong thư mục đề.
- Bấm **Nhờ Claude điền đề** để chép lời nhắn (mã đề dạng `writing:<thư mục>`, các bước của prompt
  `fill_writing_exam`, quy tắc chép nguyên văn và cắt tranh) rồi dán vào Claude Desktop hoặc Claude Code.
  Claude đọc chữ và ảnh qua tool `get_writing_sources`, điền đủ 8 câu và tự cắt tranh qua
  `save_writing_exam` (`list_writing_exams` liệt kê các đề còn thiếu). Đề mẫu có sẵn thì Claude không sửa.
- Đề chưa đủ hiện "Chưa đủ 8 câu" ở trang chủ, chưa làm bài được; đủ rồi thì có nút **Làm bài**.
- File gốc nằm trong `sources/` của thư mục đề, kèm `sources.json`. Mỗi file tối đa 25 MB, tối đa 30 file.
- PDF: app đọc chữ từng trang (tối đa 40 trang) và lấy ảnh JPEG cùng ảnh màu/xám thông thường trong file.
  Một số kiểu ảnh hiếm (CMYK, JPEG 2000, ảnh bảng màu) bị bỏ qua; khi đó chụp màn hình trang đề rồi dán
  vào là được. PDF có mật khẩu thì không mở được.
- Video đề Writing trên YouTube (như các video luyện đề có màn hình giống máy thi): dán link vào ô **Hoặc
  dán link video đề Writing trên YouTube** rồi bấm **Lấy đề từ video**. App tải video (cần nhóm tùy chọn
  `youtube`, như khi thêm video đề Speaking), cứ 2 giây xem một khung hình và giữ mỗi màn hình khác nhau
  một ảnh (tối đa 30 ảnh, đồng hồ đếm ngược nhảy số không tính là màn mới), rồi xóa video. App không đoán
  câu nào ở màn nào vì các màn đầu là phần hướng dẫn: bấm **Nhờ Claude điền đề** để Claude chọn màn có đề,
  chép chữ và cắt tranh câu 1–5, hoặc tự làm ở màn Xem & sửa đề. Màn hình hiện ngắn hơn khoảng cách
  keyframe của video (thường vài giây) có thể bị sót. Chỉ dùng video bạn có quyền dùng, để luyện tập cá
  nhân.

Gói đề Writing là một thư mục có `writing.json` (schema `src/toeic_grader/schemas/writing.schema.json`)
và ảnh tranh câu 1–5. Kiểm tra bằng `uv run toeic-app validate-test <thư mục đề>`; đề lỗi cũng hiện
"Đề lỗi" kèm lý do ở trang chủ.

## Thư mục đề

Mặc định là `<thư mục dữ liệu>/exams` (đổi bằng `[paths] exams_dir`). Lệnh `toeic-app config show`
in ra đường dẫn thật. Mỗi đề nằm trong một thư mục con:

```
exams/
  mock-001/manifest.json, q3_market.png, ...     # gói đề (SPEC 6.1)
  writing-001/writing.json, q1_bench.png, ...     # gói đề Writing
  video-cua-toi/de-03.mp4                         # video đề
  video-cua-toi/de-03.timing.json                 # file mốc, tạo bằng màn hình "Xem & sửa đề"
```

Kiểm tra đề: `uv run toeic-app validate-test <thư mục đề hoặc file .timing.json>`.

**Đổi tên, xóa đề:** nút **⋯** cạnh mỗi đề ở trang chủ có "Xem thử (không ghi âm)" (đề video), "Đổi tên" và
"Xóa đề".
- Đổi tên sửa `title` trong `manifest.json` (gói đề) hoặc trong file mốc (đề video). Video chưa có file mốc
  thì chưa đổi tên được.
- Xóa đề chuyển các file của đề vào `exams/.trash/<mã>/`, không xóa ngay. Bấm **Hoàn tác** trên thông báo
  để lấy lại. File trong thùng rác bị xóa thật khi mở app sau 7 ngày; trước đó có thể chép tay trở lại
  (xem `trash.json` trong thư mục đó để biết chỗ cũ).
- Các bài đã làm với đề đó vẫn giữ, nhưng nút xem trả lời mẫu của video ở trang xem lại sẽ không phát
  được nữa.
- Đề mẫu có sẵn của app (`mock-001`, `writing-001`) không có nút Xóa, vì mở lại app sẽ cài lại.
- Đang tách đề thì app chưa cho xóa. Video đang mở ở trang khác có thể khiến Windows khóa file; khi đó app
  báo lỗi và không đụng vào file nào.

### Gói đề (`manifest.json`)

Theo SPEC 6.1. Schema: `src/toeic_grader/schemas/manifest.schema.json`. Một vài quy ước:
- `annotations.phrase_breaks`: chỗ ngắt nằm **sau từ thứ N** (đếm từ 1) của `reference_text`.
- `document_image`/`document_data` của câu 8–10 chỉ cần ở một câu (thường là câu 8).
- `prep_s`/`resp_s` phải đúng bảng chuẩn. Đề luyện muốn đổi thời gian thì thêm `"custom_timing": true`
  (và có thể thêm `"info_reading_s"` cho thời gian đọc tài liệu trước câu 8).

### Thêm video đề (upload hoặc YouTube)

Trang chủ có khối **Thi tiếp** (đề chưa làm gần nhất, một nút Làm bài) và **Bài vừa làm**, rồi đến ô
**Thêm đề video**: kéo thả file, bấm "Chọn file video", hoặc dán link YouTube vào cùng một ô. Thanh các
bước cho biết đang ở đâu: Tải lên (hoặc Tải về) → Kiểm tra video → Đánh dấu mốc → Tách đề → Sẵn sàng.
- **Từ máy tính:** chọn hoặc kéo thả file `.mp4`, `.m4v`, `.webm`, `.mov`, `.mkv` (tối đa
  `[import] max_upload_mb`, mặc định 4096 MB). File `.mov`/`.mkv` được đóng gói lại thành `.mp4` mà không
  chuyển mã, nên chỉ nhận khi là H.264 + AAC/MP3.
- **Từ YouTube:** dán link một video (không nhận playlist hay kênh). "Nét" (mặc định) tải hình (tối đa
  1080p) và tiếng riêng rồi ghép trên máy, lỗi thì tự quay về 360p; "Nhanh" lấy bản 360p có sẵn hình và
  tiếng (chữ tài liệu câu 8 khó đọc). Video
  giới hạn tuổi hoặc bị YouTube hỏi "không phải bot" thì chọn trình duyệt đã đăng nhập ở "Tùy chọn tải
  YouTube" (nên thử Firefox; Chrome/Edge trên Windows thường không đọc được cookie). Cookie chỉ đưa cho
  yt-dlp, không được lưu hay ghi log. **Điều khoản YouTube không cho phép tải video về** nếu YouTube
  không cho phép rõ ràng hoặc chủ video không đồng ý; chỉ tải video bạn có quyền dùng, để luyện riêng.
- yt-dlp hỏng theo YouTube vài tuần một lần. Tải lỗi thì cập nhật bằng
  `uv sync --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs` (tắt server trước;
  giữ nguyên `--extra youtube`, thiếu nó thì lệnh sẽ gỡ yt-dlp thay vì cập nhật).

App kiểm tra video (có hình và tiếng, dài 10 giây đến `[import] max_minutes` phút, codec trình duyệt phát
được: H.264, VP9, AV1; HEVC bị từ chối vì app không chuyển mã), lưu vào `exams/<tên>/<tên>.mp4` kèm
`source.json` (nguồn, ngày thêm, phiên bản công cụ), rồi **tự đánh dấu mốc** từ tiếng bíp (vài giây với
video 20 phút):
- Tìm đủ 11 câu và mốc hợp lệ: app tự lưu file mốc, thẻ hiện "Thi ngay", "Xem thử", "Xem & sửa đề", kèm
  danh sách câu có đồng hồ trong video khác chuẩn ETS và cách app căn chỉnh (ví dụ "Câu 11: video cho
  chuẩn bị 30 s, app tự đếm thêm 15 s cho đủ 45 s"). Thi được ngay.
- Sau đó app **tự tách đề chạy nền** (`[import] auto_split`, mặc định bật): chụp ảnh câu 3–4 và tài liệu
  câu 8, chép lời câu hỏi, trả lời mẫu và đoạn văn câu 1–2 bằng Whisper (vài phút; chỉ ảnh hưởng chấm
  nội dung, không chặn thi). App chỉ điền ô còn trống, không ghi đè chữ bạn đã sửa. Chữ do máy chép có
  thể sai: hãy xem lại trên màn hình sửa đề.
- **Bảng 11 ô** (trên thẻ thêm video và mục "Xem 11 câu" của mỗi đề ở trang chủ): xanh là ổn, vàng là
  nên xem (kèm lý do như "chưa có chữ câu hỏi", "chưa có ảnh tranh"), đỏ là thiếu mốc, xanh dương là đang
  tách. Bấm một ô để mở màn hình sửa đề đúng câu đó.
- Thiếu câu: app mở màn hình **Xem & sửa đề** với mốc gợi ý đã điền sẵn; bạn chỉ đánh dấu các câu còn
  thiếu. File được tự lưu khi đủ 11 câu và hợp lệ.
- Không có tiếng bíp: mở màn hình sửa đề trống như trước.
- Video đã có file mốc thì không bao giờ bị ghi đè. Tắt cả bước này bằng `[import] auto_marks = false`.

### Video đề có lẫn trả lời mẫu và phần chữa bài

Khi thi, app **chỉ phát các đoạn đề** đã đánh dấu. Mỗi câu: phát đoạn đề → (đếm giờ chuẩn bị nếu
video chưa có) → bíp, dừng video, hiện đồng hồ đếm ngược, ghi âm → nhảy sang đề câu sau. Phần trả lời
mẫu và phần giáo viên chữa không bao giờ được phát khi thi; sau khi nộp bài, trang xem lại có nút
"Xem trả lời mẫu" và "Xem giáo viên chữa" cho từng câu.

Tạo hoặc sửa file mốc ở màn hình **Xem & sửa đề** (trang chủ → "Xem & sửa đề", hoặc bấm một ô của bảng
11 câu):
- **Bên trái:** video, nút tua (−1 s, −0,1 s, Phát, +0,1 s, +1 s) và hai trục thời gian. Trục "Cả đề"
  hiện đoạn của cả 11 câu: bấm để tua, bấm vào một đoạn để chọn câu. Trục dưới phóng to câu đang chọn:
  kéo hai đầu đoạn (hoặc cờ P/R của đồng hồ) để chỉnh, video tua theo.
- **Bên phải:** 11 câu (dấu tích là đã có đoạn đề). Mỗi mốc có nút **−0,5 s**, **+0,5 s**, **Đặt ở đây**
  (lấy vị trí đang phát); thêm đoạn bằng "Bắt đầu đoạn đề ở đây" rồi "Kết thúc ở đây". **Nghe thử câu
  này** phát đúng phần sẽ phát khi thi rồi nói app sẽ đếm bù bao nhiêu giây.
- **Tự lưu:** không có nút Lưu. Mỗi lần sửa, app lưu khi cả file hợp lệ ("Đã tự lưu lúc …"); chưa hợp lệ
  thì báo lý do ngay dưới tiêu đề và giữ nguyên bản đang sửa. **Hoàn tác / Làm lại** (Ctrl+Z / Ctrl+Y)
  áp dụng cho mọi thay đổi, kể cả Gợi ý mốc và Tách đề.
- **Nâng cao** (đóng sẵn): tên đề, thời gian tùy chỉnh, khung che đồng hồ, xuất gói đề.

Phím tắt vẫn dùng được (bấm nút **?** hoặc phím `?` để xem):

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
lịch 11 câu chuẩn để điền đoạn đề, mốc `P`/`R` và trả lời mẫu. Sau đó app xem hình ở đầu mỗi câu (câu
2–11) và bỏ phần video còn ở cuối câu trước (khung nhỏ có giáo viên đọc trả lời mẫu, thông báo "Stop
Talking"), để đoạn đề bắt đầu đúng ở màn đề hoặc màn hướng dẫn. Đây là bản nháp: xem "Ghi chú từng câu"
và nghe thử từng câu; không ổn thì bấm Hoàn tác. Câu không thấy tiếng bíp được để trống để đánh
dấu tay; app không đoán. Hai câu cùng thời gian trả lời (ví dụ câu 5 và 6) mà mất một tiếng bíp thì có
thể bị lệch một câu, nên app nhắc kiểm tra các câu bên cạnh. Phần text, ảnh và giáo viên chữa bạn đã
làm tay được giữ nguyên.

Có video (thường là video quay từ phần mềm thi thử) dùng hai tiếng bíp hơi khác nhau: một tiếng khi
đồng hồ bắt đầu chạy, một tiếng khi hết giờ. App nhận ra kiểu này, ghép từng cặp thành một khoảng giờ
(chuẩn bị, đọc tài liệu, trả lời) rồi khớp với lịch theo độ dài từng khoảng. Dòng đầu phần gợi ý khi đó
ghi cả hai tần số.

**Tách đề tự động:** khi đã có mốc, nút "Tách đề" làm một lượt cho cả 11 câu:
- chụp ảnh tranh câu 3–4 (giữa giờ chuẩn bị) và ảnh tài liệu câu 8 (giữa giờ đọc tài liệu), rồi tự
  cắt bỏ thanh tiêu đề, logo, đồng hồ: app so khung đó với nền chung của các màn đếm ngược trong cùng
  video và chỉ giữ phần khác. Không chắc chắn thì giữ nguyên khung. Khi đã cắt, app vẫn lưu nguyên khung
  bên cạnh và có nút **Dùng nguyên khung** nếu bạn thấy cắt chưa đúng;
- chép lời câu hỏi câu 5–11 (bỏ câu nhắc "Begin preparing now");
- chép lời trả lời mẫu; với câu 1–2, lời giáo viên đọc mẫu cũng được dùng làm đoạn văn.

Ô nào bạn đã điền thì giữ nguyên. App không đọc chữ trên ảnh (không dùng OCR), nên video không có giáo
viên đọc mẫu thì đoạn văn câu 1–2 phải gõ tay. Kết quả hiện ở phần "Ảnh và chữ của đề" của từng câu; nút
**Tách lại câu này** xóa bản nháp của câu đó rồi tách lại (hoàn tác được). Chữ do máy nghe nên là bản
nháp, cần đọc lại.

**Che đồng hồ của video:** bấm "Vẽ khung che đồng hồ video" rồi kéo chuột lên chỗ đồng hồ in trong
video. Khi thi, app phủ đồng hồ của chính nó lên đúng chỗ đó.

**Tạo đề từ video** (mọi thứ nằm trong thư mục đề của bạn, không đi đâu khác):
- "Chụp khung đang xem": lưu khung đang xem làm ảnh tranh câu 3–4 hoặc ảnh tài liệu câu 8 (không cắt).
- "Chép lời đoạn đề (nháp)" và "Chép lời trả lời mẫu": Whisper trên máy chép lời các đoạn đã đánh dấu
  vào ô "Text đề". Đây là bản nháp do máy nghe, cần đọc và sửa lại. Lời trả lời mẫu hiện ở trang xem
  lại.
- "Xuất thành gói đề": tạo thư mục `<tên video>-pack/` (manifest.json, ảnh, file tiếng câu hỏi cắt từ
  video) để luyện lại như một gói đề, không cần video. Cần đủ đoạn văn câu 1–2, ảnh câu 3, 4, 8 và câu
  hỏi câu 5–11.

Bấm "Xem thử" để chạy bản đã cắt mà không ghi âm. Định dạng file: xem
`src/toeic_grader/schemas/timing.schema.json`, `docs/luu-tru/PLAN_PHASE_1.md` mục 2 và `docs/luu-tru/PLAN_PHASE_2.md`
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
4. Trong lúc thi, để ý chấm đỏ cạnh RESPONSE TIME: chỉ hiện khi đang trả lời (mic đang ghi), không hiện
   khi đọc đề hay chuẩn bị.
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
uv run python scripts/build_mcpb.py   # đóng gói dist/toeic-speaking.mcpb (cần Node.js)
uv run python scripts/build_windows.py   # dựng bộ cài Windows (cần Inno Setup 6), xem mục bộ cài
```

### Chế độ bộ máy cho Nhịp (Nhịp TOEIC 2.0, đang gộp)

Từ thư mục `engine/`, các lệnh trên chạy như cũ. Khi gộp vào Nhịp (ADR-006 ở `../docs/`), máy chủ Nhịp chạy app
ở **chế độ bộ máy**:

```powershell
$env:TOEIC_ENGINE_KEY = "<khoá ngẫu nhiên, ít nhất 32 ký tự>"
uv run toeic-app serve --engine
```

- Chỉ có API JSON (`/api/...`), không phục vụ trang; nghe một cổng trống trên 127.0.0.1 và in đúng một dòng
  `{"engine": "ready", "port": …, "version": …}` khi sẵn sàng.
- Mọi yêu cầu phải có header `X-Engine-Key` bằng khoá trong biến môi trường (không bao giờ đưa khoá vào dòng
  lệnh); yêu cầu có `Origin` (tức là trình duyệt gọi thẳng) hay `Host` lạ bị từ chối. Thiếu khoá hoặc khoá ngắn
  thì không khởi động (mã thoát 2).
- Bình thường không cần gõ lệnh trên: `node tools/server.mjs` (và `Nhip.cmd`) của Nhịp tự chạy
  `serve --engine --exit-on-stdin-close` bằng Python của `engine/.venv`, với khoá mới mỗi lần, dữ liệu và cấu hình ở
  `<thư mục dữ liệu Nhịp>/noi-viet/`, rồi chuyển tiếp `/api/sw/*` tới bộ máy. `--exit-on-stdin-close` làm bộ máy tự
  tắt khi máy chủ Nhịp thoát hay chết; bộ máy chết khi đang chạy thì Nhịp khởi động lại một lần (tối đa một lần
  mỗi 10 phút), trạng thái xem ở `GET /api/sw-status`.
- Chạy `serve` không có `--engine` vẫn là app cũ đầy đủ giao diện, cho tới khi màn mới trong Nhịp xong (G9).

**Giao diện:** theo [DESIGN.md](DESIGN.md) (token, component, tham chiếu GOV.UK). Mở `/styleguide.html` khi app
đang chạy để xem mọi component ở mọi trạng thái; thêm component mới vào cả hai nơi. Màn thi
(`exam.html`, `video-exam.html`, `writing-exam.html`) giữ giao diện giống đề ETS, không theo DESIGN.md.
`tests/test_ui_tokens.py` kiểm độ tương phản và chặn mã màu nằm ngoài `:root`.

**Đo thử model phát âm (Giai đoạn 5-PA, bước PA0; chỉ dùng khi phát triển, không có trong bản cài):**

```powershell
powershell -ExecutionPolicy Bypass -File scripts\pa0_run.ps1        # cả 6 bản model, 300 câu
powershell -ExecutionPolicy Bypass -File scripts\pa0_run.ps1 -N 100 -Variants "zipa:int8,zipa:fp32"
```

- **Các bước:**
  1. Cài nhóm thư viện `pa` (torch, torchaudio, transformers, onnx). Nhóm này không nằm trong nhóm dev, nên
     `uv sync` thường không kéo torch về.
  2. Tải khoảng 3,7 GB (hai model wav2vec2, ZIPA, speechocean762) vào
     `%LOCALAPPDATA%	oeic-grader\dev-cache`, không vào repo.
  3. Xuất wav2vec2 sang ONNX và INT8.
  4. Đo tốc độ, RAM đỉnh, độ lệch âm vị, và độ khớp GOP với điểm chuyên gia.
- **Kết quả:** ghi ở `dev-cache\pa0\summary.json`.
- **Chạy lại:** dừng giữa chừng thì chạy lại script; bước nào đã xong sẽ được bỏ qua.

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
  pronunciation/            Giai đoạn 5-PA: lexicon (phiên âm chuẩn từ từ điển CMU, không đoán),
                            phoneset (ARPAbet -> ký hiệu IPA của model, biến thể bình thường),
                            acoustic (chạy model ONNX), gop (căn âm, GOP, chọn âm nghi sai)
  exams/video_tools.py      chụp khung hình, tách tiếng video, xuất gói đề từ video
  exams/split_exam.py       tách đề tự động từ video (ảnh, lời đề, trả lời mẫu)
  sessions.py               tạo bài, lưu bản ghi, xóa bài
  launcher.py               khởi động: nhận ra cổng bận (của bộ máy hay chương trình khác), tìm cổng trống
  claude_desktop.py         khai báo MCP server trong file cấu hình Claude Desktop
  grading/                  kiểm tra điểm (SPEC 11), lưu điểm, quy đổi 0–200, báo cáo Markdown
  mcp_server/               MCP server toeic-speaking: tool, resource, prompt, bằng chứng gọn
  prompts/                  prompt chấm, quy trình 4 prompt MCP, rubric 8 dạng câu
  web/                      FastAPI (api.py, security.py) + giao diện HTML/JS thuần (static/)
  schemas/                  JSON schema (manifest, timing, evidence, item_grade, session_summary)
  sample_exams/mock-001     đề mẫu tự soạn
  cli/                      toeic-app, toeic-mcp, toeic-grade (GĐ 4)
tests/                      pytest; tests/e2e chạy Chromium với mic giả
scripts/build_windows.py    dựng bộ cài Windows; scripts/installer/ chứa bản dịch tiếng Việt
scripts/smoke_windows.py    cài thử, chạy thử, gỡ bộ cài trong môi trường sạch
```

## Giấy phép

Xem [LICENSES.md](LICENSES.md).
