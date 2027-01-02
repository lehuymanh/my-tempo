<div align="center">

<img src="assets/favicon.svg" width="88" alt="Biểu tượng Nhịp">

# Nhịp — Sổ học TOEIC

**Sổ học TOEIC cá nhân đủ 4 kỹ năng, chạy hoàn toàn trên máy của bạn.**<br>
Lịch buổi học · Từ vựng ôn giãn cách FSRS-6 · Bài tập Part 1–7 · Chép chính tả · Thi thử · Luyện Nói & Viết

[![Bản mới nhất](https://img.shields.io/github/v/release/lehuymanh/my-tempo?label=b%E1%BA%A3n%20m%E1%BB%9Bi%20nh%E1%BA%A5t)](https://github.com/lehuymanh/my-tempo/releases/latest)
[![Giấy phép MIT](https://img.shields.io/badge/gi%E1%BA%A5y%20ph%C3%A9p-MIT-blue)](LICENSE)
![Windows | macOS](https://img.shields.io/badge/n%E1%BB%81n%20t%E1%BA%A3ng-Windows%20%7C%20macOS-lightgrey)
![Dữ liệu chỉ trên máy bạn](https://img.shields.io/badge/d%E1%BB%AF%20li%E1%BB%87u-ch%E1%BB%89%20tr%C3%AAn%20m%C3%A1y%20b%E1%BA%A1n-success)

[**Tải về**](https://github.com/lehuymanh/my-tempo/releases/latest) · [Cài đặt](#cài-đặt) · [Bắt đầu sử dụng](#bắt-đầu-sử-dụng) · [Hướng dẫn đầy đủ](huong-dan.html) · [Lịch sử phiên bản](CHANGELOG.md)

</div>

---

## Nhịp là gì

Nhịp là cuốn sổ học TOEIC cho **một người học**: ghi lại từng buổi học trên lớp, ôn từ vựng đúng lúc sắp quên, làm lại bài tập, xem mình hay sai ở đâu và luyện cả Speaking lẫn Writing, tất cả trong một ứng dụng.

**Vì sao có Nhịp**

- **Học đều, không học dồn.** Lịch buổi học, thẻ từ đến hạn và gợi ý "hôm nay nên làm gì" giúp bạn học mỗi ngày một ít thay vì ôn dồn trước kỳ thi.
- **Dựa trên phương pháp có bằng chứng.** Ôn giãn cách (FSRS-6), tự kiểm tra, xoáy vào lỗi sai, ghi chú Cornell. Trang **Phương pháp học** trong ứng dụng giải thích từng lựa chọn kèm nguồn nghiên cứu.
- **Dữ liệu là của bạn.** Mọi thứ nằm trên máy bạn và chạy được khi không có mạng: không tài khoản, không máy chủ bên ngoài.

## Tính năng

| Nhóm | Bạn làm được gì |
| --- | --- |
| **Lịch & buổi học** | Lịch lớp theo tuần, mục tiêu trước buổi, ghi chú Cornell, tự đánh giá cuối buổi |
| **Từ vựng** | Thẻ ôn giãn cách **FSRS-6**; nhập CSV/TSV/Anki; bôi đen tạo thẻ ngay trong bài; từ điển offline lõi **11.970** từ (IPA Mỹ/Anh, họ từ, CEFR) + từ điển học tập TOEIC **150** mục (`data/tu-dien-hoc-tap.js`) + từ điển Anh–Việt offline (**7.682** mục Wiktionary, **4.318** cặp câu Tatoeba); ngăn kéo tra nhanh, trích câu báo thật và dịch nhanh opt-in |
| **Listening & Reading** | Bài tập Part 1–7 có chấm điểm; lặp đoạn nghe A–B ở 0,75× / 1× / 1,15×; sổ lỗi sai và **Luyện lại câu sai** (đúng ở 2 ngày khác nhau mới tính là đã vững) |
| **Chép chính tả** | Nghe chép từng câu từ bài nghe, video kèm phụ đề hoặc YouTube nhúng; gom cụm/playlist, gộp/tách bài và lá chắn phụ đề/tiện ích |
| **Thi thử** | Phòng thi 100/200 câu giống thi thật (chuẩn ETS), tuỳ chỉnh giờ luyện linh hoạt từng phút theo từng Part/cụm Part, dựng đề từ PDF, khoá đáp án, xuất CSV/XLSX |
| **Nói & Viết** | Phòng luyện Speaking Q1–Q11 (ghi âm 16 kHz) và Writing Q1–Q8; tự chấm theo rubric ETS hoặc nhờ trợ lý AI chấm; dựng đề Speaking từ video bạn có |
| **Từ điển Hình ảnh** | Xem trang sách *4800 Visual TOEIC Words* của chính bạn đã Việt hoá, thêm từ trên tranh vào thẻ ôn; nhập cả cuốn bằng một tệp gói |
| **Tiến độ** | Điểm ước tính L/R (`/495`), S/W (`/200`); **Gợi ý hôm nay** chọn 1–2 việc nên làm trước; tổng kết tuần |
| **Linh vật & Báo thức** | 8 linh vật đi dạo tự nhiên trên màn hình (tự nấp khi thi/in); báo thức nhắc học góc màn hình trên Windows |
| **An toàn dữ liệu** | Tự sao lưu mỗi ngày, xuất/nhập bản sao lưu, tuỳ chọn sao lưu vào thư mục OneDrive/Google Drive trên máy |

## Cài đặt

### Yêu cầu hệ thống

| | Windows | macOS |
| --- | --- | --- |
| Hệ điều hành | Windows 10 hoặc 11, 64-bit | macOS 13.5 trở lên (chip Apple hoặc Intel) |
| Trình duyệt | Microsoft Edge (có sẵn) hoặc Chrome | Chrome, Edge hoặc Safari |
| Dung lượng | khoảng 120 MB sau khi cài | khoảng 120 MB sau khi cài |
| Quyền quản trị | Không cần | Không cần |

Phần Nói & Viết (tuỳ chọn) tải thêm khoảng 600 MB khi cài; cần **Windows 10/11 64-bit x64** (chưa hỗ trợ Windows ARM64) hoặc **macOS 14 (Sonoma) trở lên trên chip Apple Silicon (M1+)** (chưa hỗ trợ Mac Intel).

### Windows (khuyên dùng)

1. Tải **`Nhip-Setup-<phiên bản>.exe`** ở trang [Releases](https://github.com/lehuymanh/my-tempo/releases/latest).
2. Nhấp đúp tệp vừa tải, bấm **Cài đặt**, xong bấm **Xong**: Nhịp mở ngay.
3. Từ lần sau, bấm lối tắt **Nhịp TOEIC** ở Start Menu hoặc Desktop.

> [!NOTE]
> Trình cài chưa có chữ ký số nên Windows SmartScreen có thể báo *"Windows protected your PC"*: bấm **More info** → **Run anyway**. Muốn chắc tệp không bị sửa, so mã SHA-256 với tệp `.sha256` đi kèm.

Cách cũ vẫn dùng được: tải `Nhip-<phiên bản>-windows-x64.zip`, giải nén rồi nhấp đúp `Cai-dat-Nhip.cmd`.

### macOS

1. Tải **`Nhip-<phiên bản>-macos.zip`** ở trang [Releases](https://github.com/lehuymanh/my-tempo/releases/latest) (Safari tự giải nén).
2. Mở **Terminal**, gõ `bash ` (có dấu cách), kéo tệp **`Cai-dat-Nhip.command`** vào cửa sổ rồi nhấn Enter. Trình cài tự tải Node.js (kiểm SHA-256) và cài vào `~/Nhip`.
3. Từ lần sau, mở **Nhịp TOEIC** trong Launchpad hoặc Spotlight.

> [!NOTE]
> macOS chặn tệp tải về thì vào **Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Vẫn mở**, hoặc dùng cách `bash` ở bước 2. Terminal hỏi quyền vào thư mục Downloads thì bấm **Cho phép**.

### Nói & Viết (tuỳ chọn)

Phòng luyện Speaking & Writing cần thêm bộ máy chấm (Python, chạy trên máy):

- **Windows:** đánh dấu ô **Cài thêm Nói & Viết** ở bước cuối của trình cài, hoặc nhấp đúp `Cai-dat-Noi-Viet.cmd` trong thư mục Nhịp.
- **macOS:** chạy `bash ~/Nhip/Cai-dat-Noi-Viet.command`.

Xong, mở mục **Nói & Viết** và bấm **Kiểm tra lại**.

### Cập nhật và gỡ cài đặt

- **Cập nhật:** chạy trình cài của bản mới. Nhịp đang mở thì trình cài tự tắt nó; dữ liệu học, bài học và tài liệu lớp được giữ nguyên.
- **Gỡ:** Windows vào **Cài đặt → Ứng dụng → Nhịp TOEIC → Gỡ cài đặt**; macOS mở ứng dụng **Gỡ cài đặt Nhịp TOEIC**. Bạn chọn **giữ dữ liệu học** (cài lại là thấy đủ như cũ) hoặc **gỡ sạch** (dữ liệu học vào Thùng rác, khôi phục được). Trình gỡ chỉ xoá trong thư mục cài của Nhịp.

## Bắt đầu sử dụng

1. **Thiết lập (2 phút):** vào **Cài đặt**, đặt điểm mục tiêu, ngày thi và lịch lớp (ví dụ T2–T4–T6, 19:00), rồi bấm **Tạo lịch buổi học**.
2. **Mỗi buổi học:** mở buổi trên **Lịch học**, ghi mục tiêu, ghi chú Cornell, thêm từ mới, làm bài tập; cuối buổi tự đánh giá.
3. **Mỗi ngày (15–30 phút):** xem **Gợi ý hôm nay** ở Trang chủ, ôn thẻ từ đến hạn trong **Ôn tập**, xử lý câu hay sai ở **Sổ lỗi sai**, luyện thêm **Nói & Viết**.
4. **Muốn xem thử trước:** bấm **Xem thử với dữ liệu mẫu** ở Trang chủ (xoá được trong Cài đặt).

**Phím tắt hay dùng:** `Ctrl K` hoặc `/` tìm nhanh · `Alt M` tra từ · khi ôn thẻ `Space` lật, `1`–`4` chấm · khi làm bài `A`–`D` chọn, `Enter` kiểm tra.

Nhịp mở trong **cửa sổ riêng** (chế độ ứng dụng của Edge/Chrome) và tự tắt khoảng 2 phút sau khi bạn đóng mọi trang Nhịp. Muốn mở bằng thẻ trình duyệt thường: tạo tệp trống `du-lieu\.mo-bang-tab` trong thư mục Nhịp.

Hướng dẫn đầy đủ từng màn hình: [`huong-dan.html`](huong-dan.html) (hoặc menu **⋯ → Hướng dẫn sử dụng** trong ứng dụng).

## Nhờ trợ lý AI thêm bài học

Thả tài liệu lớp (BTVN `.docx`, PDF, ảnh chụp đề, danh sách từ…) vào `content/_inbox/`, rồi nhờ Claude Code (hoặc agent lập trình khác đọc [`AGENTS.md`](AGENTS.md)):

```
/them-bai-hoc buổi 02/10, tài liệu trong content/_inbox
```

Agent đọc tài liệu, tạo buổi học gồm bài học, từ vựng, bài tập có chấm điểm, chép tệp gốc sang `tai-lieu/`, kiểm tra rồi đóng gói. Agent **không bịa đáp án** (không có đáp án thì để trống) và không tự xoá tệp của bạn. Chấm bài Nói & Viết qua MCP `toeic-speaking`: xem [`docs/agent/noi-viet.md`](docs/agent/noi-viet.md).

## Quyền riêng tư

Dữ liệu học, bài nói, bài viết, video và tài liệu lớp **không rời máy bạn**, trừ phần bạn tự chọn gửi cho AI (xem dưới). Máy chủ của Nhịp chỉ nghe trên `127.0.0.1`, kiểm tra `Host`, `Origin` và mã thông báo.

Nhịp chỉ kết nối mạng khi bạn chủ động dùng:

- `Alt M`: tra nhanh Merriam-Webster trong một cửa sổ nhỏ (cần mạng, chỉ từ tra được gửi đi);
- tra từ trực tuyến, ảnh minh hoạ, Datamuse, GOV.UK, giọng đọc trực tuyến (Google/Microsoft khi bạn bật), YouTube nhúng và chấm bằng AI (chỉ từ tiếng Anh cần tra, hoặc bài bạn chọn chấm, được gửi đi);
- **Câu báo tiếng Anh & dịch nhanh** (chỉ khi bạn bấm trong ngăn kéo tra từ): gọi `/api/news` (VOA Learning English, Global Voices, Wikinews; The Guardian chỉ bật khi bạn đặt khoá riêng và chỉ giữ trong RAM ≤ 24 giờ) và `/api/translate` (MyMemory ẩn danh, chỉ gửi chuỗi đang dịch); kết quả bài báo (trừ Guardian) và bản dịch được đệm cục bộ trong SQLite `dict_cache`;
- **Nhờ AI soạn bài** (trang Gửi tài liệu): nội dung các tệp bạn chọn (kể cả ảnh) và ghi chú kèm theo được gửi tới Claude (Anthropic) bằng tài khoản Claude Code trên máy bạn. Nhịp hỏi đồng ý lần đầu, không gửi ghi chú học, kết quả hay tiến độ ôn. Các trợ lý AI khác bạn tự mở cũng nhận nội dung mà bạn nhờ chúng đọc;
- **Nhờ AI tìm đề** (trang Gửi tài liệu): chỉ phần muốn luyện và mức điểm bạn chọn được gửi tới Claude để tìm trên web. Nhịp hỏi đồng ý lần đầu và không tự tải đề;
- tải mô hình nhận dạng giọng nói và giọng đọc Kokoro (HuggingFace) lần đầu khi bạn chọn tải; trình cài tải Node.js và Python theo phiên bản ghim, có kiểm SHA-256.

Chi tiết và cách báo lỗi bảo mật: [SECURITY.md](https://github.com/lehuymanh/my-tempo/blob/main/SECURITY.md).

## Dành cho nhà phát triển

**Chạy từ mã nguồn** (cần [Node.js](https://nodejs.org) **22.13 trở lên** cho máy chủ SQLite `tools/server.mjs`; CLI nội dung `tools/content.mjs` chạy từ Node 18+; không cần `npm install`, dự án không có thư viện ngoài):

```bash
node tools/launch.mjs              # mở Nhịp như người dùng (máy chủ cục bộ, tự tắt)
node tools/server.mjs              # máy chủ phát triển, không tự tắt (http://127.0.0.1:5180)
npm run check                      # dựng nội dung + toàn bộ test
npm run package                    # gói Windows (.zip); thêm -- --mac hoặc -- --setup (cần Inno Setup 6)
```

Mở thẳng `index.html` cũng chạy được phần Listening, Reading và Từ vựng; khi đó dữ liệu nằm trong trình duyệt.

| Thư mục | Nội dung |
| --- | --- |
| `index.html`, `css/`, `js/` | Ứng dụng web tĩnh, script cổ điển trong namespace `window.TA` (chạy được cả qua `file://`) |
| `tools/` | Máy chủ SQLite, trình cài và đóng gói, CLI nội dung, máy chủ MCP, test |
| `engine/` | Bộ máy Nói & Viết (Python 3.12, FastAPI, MCP) |
| `content/` | Nội dung lớp (`sessions/`, `_inbox/`, mẫu, schema) |
| `docs/` | Bảng điều khiển Spec & tài liệu ([`docs/README.md`](https://github.com/lehuymanh/my-tempo/blob/main/docs/README.md)): đặc tả sống, ADR, quy trình cho agent và kho lưu trữ |

Nguyên tắc: không thêm thư viện ngoài, không chuyển sang ES modules hay framework; chạy `npm run check` trước mỗi thay đổi. Kiến trúc tổng thể & bất biến: [`ARCHITECTURE.md`](https://github.com/lehuymanh/my-tempo/blob/main/ARCHITECTURE.md). Bản đồ cho agent lập trình: [`AGENTS.md`](AGENTS.md). Mục lục Spec & tài liệu: [`docs/README.md`](https://github.com/lehuymanh/my-tempo/blob/main/docs/README.md).

**Báo lỗi, góp ý:** mở [Issue](https://github.com/lehuymanh/my-tempo/issues), ghi phiên bản, hệ điều hành và các bước gặp lỗi. Lỗi bảo mật: xem [SECURITY.md](https://github.com/lehuymanh/my-tempo/blob/main/SECURITY.md).

## Giấy phép

Mã nguồn phát hành theo giấy phép [MIT](LICENSE). Sách *4800 Visual TOEIC Words* và tài liệu lớp **không đi kèm** Nhịp: Từ điển Hình ảnh chỉ hiển thị dữ liệu bạn tự dựng từ sách của chính mình, và dữ liệu đó không được đưa lên mạng.
