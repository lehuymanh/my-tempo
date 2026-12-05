# Kế hoạch: đóng gói bộ cài Windows (Giai đoạn 5, mục "Đóng gói bộ cài")

Trạng thái: **đã duyệt ngày 25/11/2026** theo đề xuất, với A1 (chỉ bạn và người quen, miễn phí), B kèm sẵn
`small`, C kèm YouTube, D Python nhúng + Inno Setup. Đã triển khai; xem mục 11.

## 1. Mục tiêu

Một người không biết lập trình tải một file `.exe`, cài đặt, rồi bấm biểu tượng "TOEIC Speaking" để luyện
thi. Họ không cần cài Python, uv, Node hay ffmpeg, cũng không cần mở dòng lệnh.

- **Máy đích:** Windows 10/11 64-bit, như SPEC mục 1 (Core i5/Ryzen 5, RAM 8 GB, không cần card đồ họa).
- **macOS nằm ngoài phạm vi lần này.** Muốn có bản Mac thì phải dựng ngay trên một máy Mac, mà dự án không
  có máy Mac lẫn CI (code chỉ để local).
- **Đạt khi:**
  1. Cài được trên một máy Windows chưa từng có Python/uv, không cần quyền quản trị (trừ trường hợp phải cài
     VC++ Runtime, xem mục 5).
  2. Thi trọn một đề, phân tích xong, xem lại được.
  3. Kết nối được Claude Desktop để chấm bài.
  4. Chạy được khi đường dẫn có dấu cách hoặc dấu tiếng Việt, ví dụ `C:\Users\Nguyễn Văn A\...`.

## 2. Cách đóng gói (câu D)

**Đề xuất: Python "nhúng" kèm sẵn các gói, cộng một trình cài Inno Setup.**

- **Python:** lấy bản CPython 3.12 dựng sẵn của python-build-standalone, đúng loại uv đang dùng trên máy
  bạn. Code: MIT; CPython: giấy phép PSF. Gói này chép sang chỗ khác vẫn chạy.
- **Các gói Python** được cài thẳng vào bản Python đó, đúng phiên bản trong `uv.lock`, không qua venv.
  Không cài nhóm dev (playwright, pillow, pytest...).
- **Code** chạy y như lúc bạn chạy test. Không biên dịch hay đóng băng gì, nên không có lỗi kiểu "thiếu
  module khi đóng gói".
- **Thư mục cài:** `%LOCALAPPDATA%\Programs\TOEIC Speaking\`, nên không cần quyền quản trị.
  - Trình cài tạo lối tắt ở Start menu và ngoài màn hình.
  - Có mục gỡ cài đặt trong Settings → Apps.
  - Gỡ app thì **giữ** dữ liệu bài thi trong `%LOCALAPPDATA%\toeic-grader`.
- **Dựng:** một lệnh duy nhất `uv run python scripts/build_windows.py`, ra `dist\TOEIC-Speaking-Setup-<phiên bản>.exe`.

**Vì sao không chọn PyInstaller?**
- Nó là GPL kèm ngoại lệ, và phần khởi động của nó nằm luôn trong file exe phát hành, nên cần bạn duyệt.
- librosa nạp module kiểu lười (lazy_loader), ctranslate2 và PyAV có DLL riêng. Cả ba hay phải vá tay khi
  đóng gói bằng PyInstaller.
- Phần mềm diệt virus hay báo nhầm file exe do PyInstaller tạo.

**Về Inno Setup:**
- Giấy phép riêng, cho dùng miễn phí cả vào việc thương mại.
- Từ bản 6.5 (8/2025), tác giả *đề nghị* người dùng thương mại mua license; dùng phi thương mại thì không
  cần.
- Chỉ cài trên máy dựng, không vào app. Tôi sẽ cài bằng `winget install JRSoftware.InnoSetup`.

**Phương án khác:**
- **(2) PyInstaller:** cần bạn duyệt thành phần GPL kèm ngoại lệ, và nhiều rủi ro như trên.
- **(3) Chỉ một file zip "portable":** giải nén là chạy, không có trình cài hay mục gỡ cài đặt. Nhẹ việc
  nhất, nhưng kém tiện với người không rành máy tính.

## 3. Cách app khởi động khi đã cài

- **Bấm lối tắt** sẽ chạy `python.exe -m toeic_grader.cli.app serve`.
  - Một cửa sổ dòng lệnh thu nhỏ hiện dòng "App đang chạy, đóng cửa sổ này để tắt", rồi trình duyệt tự mở.
  - Lần đầu chạy, app tự `init`: tạo cơ sở dữ liệu và chép đề mẫu.
- **Cổng 8765 đang bận:**
  - Nếu chính app đang chạy (gọi thử `/api/health`), chỉ mở trình duyệt, không báo lỗi.
  - Nếu chương trình khác giữ cổng, app tự chọn cổng trống kế tiếp, rồi in cổng đó ra.
- **Trình duyệt:** Edge có sẵn trên mọi máy Windows 10/11, nên luôn có ít nhất một trình duyệt ghi âm được.

## 4. Kết nối Claude Desktop từ bản đã cài

- **Thêm lệnh `toeic-app connect-claude` và một nút "Kết nối Claude Desktop" trên trang chủ.**
  - Cả hai tìm file `claude_desktop_config.json` ở mọi chỗ đã biết. Hôm nay máy bạn cho thấy có ít nhất ba
    chỗ, tùy bản Claude:
    - `%APPDATA%\Claude`;
    - `Packages\Claude_...\LocalCache\Roaming\Claude`;
    - `%LOCALAPPDATA%\Claude-Data\anthropicpbc.claude_...`.
  - Tìm thấy rồi thì sao lưu file, thêm mục `toeic-speaking` trỏ vào Python của bản cài
    (`python.exe -m toeic_grader.cli.mcp`), giữ nguyên các mục khác.
  - Luôn hỏi xác nhận trước khi ghi, và báo người dùng thoát hẳn Claude để khởi động lại.
- **File `.mcpb` vẫn giữ** như Giai đoạn 3, làm phương án thay thế.

## 5. Những chỗ dễ hỏng trên máy khác, và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Máy thiếu Microsoft VC++ Runtime. python-build-standalone ghi rõ bản Windows cần nó và không kèm theo. | Trình cài kiểm tra; nếu thiếu thì chạy `vc_redist.x64.exe` chính thức của Microsoft (được phép phân phối lại). Chỉ bước này hỏi quyền quản trị. |
| Đường dẫn có dấu cách hoặc dấu tiếng Việt (ctranslate2, HF cache, SQLite) | Thử tự động với thư mục dữ liệu `...\Thử nghiệm Nguyễn\` |
| Máy không có mạng | Mọi thứ chạy offline, trừ nhập YouTube và (nếu chọn) bước tải model lần đầu |
| CPU cũ, không có AVX2 | ctranslate2 tự chọn mã máy theo CPU. Không kiểm được trên máy bạn, nên README ghi là "chưa thử". |
| SmartScreen chặn file exe chưa ký số | README hướng dẫn chọn "More info → Run anyway". Muốn hết cảnh báo thì cần chứng chỉ ký mã (trả phí hằng năm); lần này không làm. |
| Mở app hai lần | Xem mục 3 |

## 6. Dung lượng (ước tính trên máy bạn, sẽ đo thật khi dựng)

| Phần | Trên đĩa sau khi cài |
|---|---|
| Python 3.12 | khoảng 60–100 MB |
| Các gói chạy app (bỏ nhóm dev) | khoảng 610 MB |
| `deno.exe` (chỉ cần cho YouTube, câu C) | 94 MB |
| Model Whisper `small` (câu B) | 464 MB |

- **Có model và YouTube:** khoảng 1,2 GB sau khi cài. File cài nén lại có thể còn khoảng một nửa; tôi sẽ đo
  thật rồi báo con số.
- **Phần lớn nhất** là llvmlite/numba (khoảng 127 MB, librosa kéo theo) và scipy (khoảng 115 MB). Lần này
  không gỡ chúng, vì gỡ thì phải viết lại phần ngữ điệu.

## 7. Giấy phép

- Thư mục cài có `LICENSES.md` và một thư mục `licenses\` chứa văn bản giấy phép gốc của từng thành phần,
  gồm cả Python và các DLL đi kèm.
- **FFmpeg trong PyAV đang ở trạng thái "chờ quyết định"** (quyết định c của Giai đoạn 2). Bản FFmpeg đó có
  `libx264` và `libx265`, tức là GPL. Đến lúc này mới thật sự phải chốt, vì đóng gói gửi cho người khác là
  *phân phối*. Xem câu A.

## 8. Kiểm thử

- **Tự động, trên máy bạn:** `scripts/build_windows.py --smoke` chạy bản đã dựng trong môi trường "sạch".
  - Môi trường sạch: PATH chỉ còn thư mục Windows (không uv, không Python hệ thống), thư mục dữ liệu nằm ở
    đường dẫn có dấu tiếng Việt.
  - Các bước chạy thử:
    1. Mở server và tải trang chủ.
    2. Tạo bài thi bằng audio TTS mẫu, phân tích đủ 11 câu.
    3. Chạy MCP server qua stdio và gọi `list_sessions`.
    4. Cài vào một thư mục tạm bằng file setup rồi gỡ ra.
- **Bộ test hiện có** (`uv run pytest`) vẫn chạy như cũ.
- **Trên máy khác:** Windows 11 Home không có Windows Sandbox. Để thử "máy sạch" thật, bạn có hai cách:
  - cài lên một máy khác;
  - tạo một tài khoản Windows mới trên chính máy này.

  Tôi viết sẵn danh sách các bước thử, mỗi bước khoảng 15 phút.

## 9. Việc sẽ làm (sau khi duyệt)

1. Sửa phần khởi động: tự `init`, xử lý cổng bận, mở trình duyệt, thêm `/api/health` nếu chưa có.
2. Thêm lệnh `connect-claude` và nút trên trang chủ, có test (dùng file cấu hình giả trong thư mục tạm).
3. Viết `scripts/build_windows.py`:
   - tải Python dựng sẵn bằng uv;
   - cài các gói theo `uv.lock`;
   - chép code, đề mẫu, giấy phép và (nếu chọn) model;
   - viết script Inno Setup và dựng file setup.
4. Viết bước smoke test ở mục 8.
5. Cập nhật README (mục "Cài đặt cho người dùng"), CHANGELOG và LICENSES (Inno Setup, python-build-standalone,
   VC++ Runtime).

## 10. Cần bạn quyết định

- **A. Phát hành cho ai, và xử lý FFmpeg GPL thế nào?** (SPEC 14.1 "phát hành thương mại hay không", và
  quyết định c đang treo)
  1. *Chỉ cài cho bạn và người quen, miễn phí.* Kèm FFmpeg như hiện tại; ghi rõ là GPL v3, kèm văn bản giấy
     phép và đường dẫn tới mã nguồn đúng phiên bản (`PyAV-Org/pyav-ffmpeg`).
  2. *Phát hành công khai, miễn phí.* Giống (1), nhưng phải nghiêm túc tuân thủ GPL v3 khi phân phối: kèm mã
     nguồn hoặc lời đề nghị cung cấp mã nguồn của FFmpeg, và giấy phép của app phải tương thích với GPL.
  3. *Thương mại.* Phải thay FFmpeg trong PyAV bằng một bản build chỉ LGPL (tự build PyAV trên Windows,
     nhiều công). Tôi đề nghị tách thành việc riêng, làm sau.
- **B. Model Whisper:** kèm sẵn trong bộ cài (chạy offline ngay, file cài nặng hơn khoảng 430–460 MB) hay
  tải ở lần chạy đầu (file nhẹ, nhưng lần đầu cần mạng)? Kèm model nào: `small` (đang dùng) hay `small.en`
  (SPEC 14.1, chưa đo WER)? Đề xuất: kèm sẵn `small`, đổi sau khi đo WER.
- **C. Nhập YouTube:** có kèm `yt-dlp` và `deno` không (thêm khoảng 110 MB)? Đề xuất: có, vì tính năng đã
  làm xong.
- **D. Cách đóng gói:** Python nhúng + Inno Setup (đề xuất), PyInstaller (cần duyệt GPL kèm ngoại lệ), hay
  chỉ file zip?

## 11. Kết quả (25/11/2026)

- **Bộ cài:** `dist\TOEIC-Speaking-Setup-0.3.0.exe`, 649 MB, chiếm khoảng 1,37 GB sau khi cài. Dựng mất
  khoảng 10 phút, trong đó nén chiếm 9 phút. Cài im lặng mất 70–90 giây.
- **Smoke test** (`scripts/smoke_windows.py`, chạy trên máy bạn) qua hết các bước sau:
  - cài vào `...\Thử nghiệm Nguyễn Văn A\Cài đặt\TOEIC Speaking`, trong môi trường PATH chỉ có thư mục
    Windows;
  - app trả lời sau khoảng 5 giây; mở lần hai thì nhận ra app đang chạy;
  - hai câu đọc bằng TTS của Windows được chép lời đúng bằng model đi kèm, mất 20 giây, không tải gì từ
    mạng;
  - MCP qua stdio gọi được 11 tool;
  - `connect-claude` ghi đúng đường dẫn Python của bản cài;
  - gỡ ra thì xóa sạch thư mục app và lối tắt, dữ liệu bài thi vẫn còn.
- **VC++ Runtime:**
  - Trong bộ cài, chỉ `ctranslate2`, `numba` và `soxr` cần `msvcp140.dll` từ hệ thống (`onnxruntime` cũng
    cần, nhưng chỉ dùng cho Silero VAD mà app không bật).
  - Các gói này được build bằng MSVC 14.44, nên bộ cài chỉ chạy `vc_redist` 14.52 khi máy có bản dưới
    14.44. Máy bạn có 14.50 nên không bị hỏi quyền quản trị.
  - Bước kiểm tra đọc bảng import và phiên bản linker của từng DLL; DLL mà gói tự đóng kèm (ví dụ
    scikit-learn) không tính.
- **Giấy phép:**
  - File Silero VAD (NC) bị xóa lúc dựng, có kiểm tra.
  - FFmpeg kèm theo GPL v3, có `licenses\FFMPEG-NOTICE.txt` và `licenses\GPL-3.0.txt`.
  - Mỗi gói có thư mục giấy phép riêng.
- **Thêm ngoài kế hoạch:**
  - Thẻ "Chấm bằng Claude" báo khi file cấu hình đã có `toeic-speaking` nhưng trỏ tới một bản app khác,
    ví dụ bản chạy từ mã nguồn.
  - `find_js_runtime` tìm thêm `deno.exe` trong `<prefix>\Scripts`, nơi gói `deno` đặt file khi cài vào
    Python không qua venv.
- **Chưa kiểm được:**
  - Một máy Windows sạch thật, nhất là máy chưa có VC++ Runtime: bước cài `vc_redist` chưa chạy thật lần
    nào.
  - Windows 10.
  - CPU không có AVX2.
  - Nút "Kết nối Claude Desktop" trên bản cài với Claude Desktop thật (smoke test chỉ dùng thư mục Claude
    giả).

## 12. Các bước thử trên một máy khác (khoảng 15 phút)

1. Chép `TOEIC-Speaking-Setup-0.3.0.exe` sang máy đó (USB hoặc ổ mạng) và chạy. Gặp SmartScreen thì chọn
   More info → Run anyway.
2. Nếu trình cài hỏi quyền quản trị, đó là bước cài VC++ Runtime: đồng ý. Ghi lại xem nó có hỏi không.
3. Cài xong, bấm "Mở TOEIC Speaking". Trình duyệt phải tự mở trang chủ.
4. Vào **Kiểm tra mic**, rồi làm vài câu đầu của "Đề luyện số 1". Có thể bỏ giữa chừng; ít nhất ghi được
   câu 1 và câu 5.
5. Mở **Xem lại** của bài đó. App tự phân tích từng câu đã ghi; lần đầu nạp model mất khoảng 10–20
   giây. Transcript phải giống lời bạn nói.
6. Bấm lối tắt "TOEIC Speaking" lần nữa: chỉ có trình duyệt mở lại, không có lỗi.
7. Nếu máy có Claude Desktop: bấm **Kết nối Claude Desktop**, thoát hẳn Claude, mở lại, nhắn "chấm bài
   thi gần nhất" (cần bài đủ 11 câu).
8. Gỡ app ở Settings → Apps. Thư mục `%LOCALAPPDATA%\toeic-grader` phải vẫn còn.

Gặp lỗi thì gửi lại: ảnh chụp màn hình, nội dung cửa sổ dòng lệnh thu nhỏ của app, và phiên bản Windows
(Settings → System → About).
