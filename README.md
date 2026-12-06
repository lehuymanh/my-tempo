# Nhịp — Sổ học TOEIC

> **Đang gộp (nhánh `feat/2.0-nhip`):** TOEIC Grader (Nói & Viết) đang được gộp vào Nhịp thành Nhịp TOEIC 2.0
> theo [ADR-006](docs/ADR-006-gop-noi-viet.md) và [kế hoạch v4](docs/ke-hoach-v4-gop-noi-viet.md). Mã của bộ máy
> Nói & Viết (Python) nằm ở [`engine/`](engine/README.md); cho tới khi gộp xong, TOEIC Grader vẫn cài và chạy như
> hướng dẫn trong `engine/README.md`. Bản gộp không phát hành ở trang Releases công khai của Nhịp.
> Đã cài `engine/.venv` thì `node tools/server.mjs` (và `Nhip.cmd`) tự chạy bộ máy Nói & Viết ở nền, dữ liệu của nó
> nằm trong `du-lieu/noi-viet/`; đã có khung trang `#/sw` ("Nói & Viết") và theo dõi trạng thái bộ máy (cài đặt, khởi động, lỗi) ở G5a; thư viện đề, xem lại bài làm và chấm tự động làm ở G5b–G5d.

Sổ học cá nhân cho khoá TOEIC: **lịch buổi học**, bài học, ghi chú Cornell, **từ vựng mỗi ngày với lịch ôn ngắt quãng**, bài tập, làm bài có chấm điểm, sổ lỗi sai và tiến độ so với điểm mục tiêu. Thiết kế dựa trên các nguyên tắc học có bằng chứng (xem trang **Phương pháp** trong ứng dụng hoặc `docs/khoa-hoc-hoc-tap.md`).

Ba tính năng mới:

- **Từ điển và phiên âm chuẩn:** nút **Tra từ điển** khi thêm từ điền nghĩa theo từ loại, dạng từ, họ từ, ví dụ và mức CEFR từ từ điển có sẵn trên máy (không cần mạng), còn phiên âm có huy hiệu cho biết đã kiểm chéo với CMUdict và Britfone chưa.
- **Nghe chép chính tả:** nghe từng câu rồi gõ lại, Nhịp so từng từ và hẹn ôn câu sai; tạo bài từ bài nghe của lớp, từ video hoặc âm thanh kèm phụ đề của bạn, hoặc từ YouTube (chỉ khi mở bằng `Nhip.cmd`).
- **Phòng thi và đề thi thử:** làm đề TOEIC như thi trên máy (băng nghe, đồng hồ đếm ngược, Review, phiếu trả lời cho đề in) và xem điểm quy đổi ước tính, còn đề tự dựng từ tệp nghe, PDF và khoá đáp án, hoặc từ bảng tự soạn (Excel, CSV), bằng trang **Tạo đề thi thử**: đề đủ 200 câu, mini test 100 câu khoảng 60 phút, hoặc đúng những câu của đề trung tâm (chỉ khi mở bằng `Nhip.cmd`).

## Mở ứng dụng

**Cài từ gói (người dùng Windows, không cần cài Node):** tải `Nhip-…-windows-x64.zip` ở trang [Releases](https://github.com/lehuymanh/english-journal/releases) của GitHub, giải nén, nhấp đúp `Cai-dat-Nhip.cmd`. Nhịp được cài vào `%LOCALAPPDATA%\Programs\Nhip` kèm lối tắt "Nhịp TOEIC" trên Desktop và Start Menu. Từng bước, cập nhật, gỡ, nơi lưu dữ liệu và cách sao lưu: mục [Bắt đầu](huong-dan.html#bat-dau) trong hướng dẫn. Tạo gói: `npm run package` (hoặc gắn tag `v*` để GitHub Actions tự đóng gói và phát hành).

**Nên dùng:** cài [Node.js 24 LTS](https://nodejs.org) một lần, rồi nhấp đúp **`Nhip.cmd`**. Nhịp mở trong Chrome hoặc Edge tại http://127.0.0.1:5180; dữ liệu học lưu vào `du-lieu/nhip.db` (SQLite) trên máy, tự sao lưu mỗi ngày. Giữ cửa sổ đen mở trong lúc học.

Chưa có Node: nhấp đúp **`index.html`** vẫn dùng được (Edge, Chrome hoặc Firefox, không cần mạng), dữ liệu nằm trong trình duyệt. Khi có mạng, ứng dụng tải phông chữ đẹp hơn.

**Hướng dẫn sử dụng đầy đủ:** mở **`huong-dan.html`** (hoặc menu ⋯ → *Hướng dẫn sử dụng* trong ứng dụng): cài đặt và cập nhật, nhịp học mỗi tuần, ôn thẻ, từ điển, nghe chép chính tả, làm bài, phòng thi và đề thi thử, sổ lỗi sai, nhờ AI thêm bài học, sao lưu, phím tắt, khắc phục sự cố.

> Mở bằng `index.html` thì dữ liệu lưu **trong trình duyệt trên máy này** (khoảng 5 MB, đầy sau vài tháng học): hãy vào **Cài đặt → Dữ liệu → Xuất sao lưu** hằng tuần. Chuyển sang `Nhip.cmd`: Xuất sao lưu ở `index.html`, rồi **Khôi phục từ tệp** trong `Nhip.cmd`.

## Dùng thế nào (5 phút đầu)

1. **Cài đặt**: điểm mục tiêu, ngày thi, lịch lớp (vd. T2–T4–T6, 19:00) → **Tạo lịch buổi học**.
2. **Trước buổi học**: mở buổi trên **Lịch học** và viết 1 câu mục tiêu.
3. **Sau buổi học**:
   - tab **Ghi chú**: ghi chú Cornell
   - tab **Từ vựng**: thêm từ mới
   - tab **Bài tập**: ghi kết quả và các câu sai (đề thi thử có nút **Vào phòng thi**)
   - tab **Chép chính tả**: luyện nghe chép từ bài nghe của buổi, hoặc tạo bài từ video và phụ đề
   - tab **Tự đánh giá**: phiếu cuối buổi
4. **Mỗi ngày**: **Ôn tập** các thẻ đến hạn trong khoảng 10 phút. Trang chủ cho biết hôm nay cần làm gì.

Giao diện mặc định màu sáng, ít chi tiết trang trí để dễ tập trung. Đổi Sáng, Tối hoặc Theo hệ thống trong **Cài đặt**. Khi ôn thẻ, làm bài, chép chính tả hoặc thi trong phòng thi, ứng dụng ẩn thanh điều hướng (chế độ tập trung); làm xong hoặc bấm thoát thì thanh điều hướng hiện lại.

Phím tắt:
- `Ctrl K` (hoặc `/`): tìm nhanh buổi học, từ, bài tập
- `Alt M`: tra nhanh Merriam-Webster trong một cửa sổ nhỏ (cần mạng, chỉ từ tra được gửi đi); còn có nút tròn nổi và biểu tượng khi bôi đen chữ, tắt được trong Cài đặt, tự ẩn khi thi thật
- Khi ôn thẻ: `Space` lật thẻ, `1`–`4` chấm điểm
- Khi làm bài: `A`–`D` chọn đáp án, `S` đánh dấu "chắc chắn", `Enter` kiểm tra
- Chép chính tả và phòng thi: bảng đầy đủ ở mục [Phím tắt](huong-dan.html#phim-tat) trong hướng dẫn

Muốn xem thử trước: bấm **Xem thử với dữ liệu mẫu** ở trang chủ. Xoá dữ liệu mẫu trong Cài đặt.

## Nhờ agent thêm bài học

Thả tài liệu lớp (BTVN.docx, PDF, ảnh chụp đề, danh sách từ…) vào `content/_inbox/`, rồi nhờ Claude Code:

```
/them-bai-hoc buổi 02/10, tài liệu trong content/_inbox
```

Agent đọc tài liệu, tạo `content/sessions/<ngày>-<chủ-đề>/` gồm bài học, từ vựng, bài tập (có thể làm trong ứng dụng), chép tệp gốc sang `tai-lieu/`, rồi tự kiểm tra và đóng gói vào `data/content.js`. Bạn chỉ cần **tải lại `index.html`**: buổi học được cập nhật mà không mất ghi chú hay tiến độ của bạn. Agent không tự xoá tệp trong `content/_inbox/`; nó sẽ hỏi bạn.

Agent không bịa đáp án. Bài chưa có đáp án vẫn làm được; câu chưa có đáp án không được chấm. Khi giáo viên gửi đáp án, gửi cho agent (dán vào chat hoặc thả tệp vào `content/_inbox/`), tải lại ứng dụng (ứng dụng báo bài nào có đáp án mới, kèm nút **Mở bài**), mở bài đó và bấm **Chấm lại theo đáp án mới**: lần làm đã lưu được chấm lại và sổ lỗi sai được cập nhật. Nếu bạn nhờ agent tự giải, câu đó hiện nhãn **Đáp án do trợ lý đề xuất**; hãy đối chiếu với giáo viên.

Nhầm ngày buổi học? Nhờ agent sửa `date` trong `session.json` (giữ nguyên tên thư mục). Buổi học chuyển sang ngày mới cùng từ vựng và bài chưa làm, vẫn giữ ghi chú và kết quả. Nếu lịch đã có một buổi khác ở ngày mới (vd. tạo từ lịch lớp): buổi đó còn trống thì được gộp vào; đã có ghi chú thì ngày đó có hai buổi, hãy chép ghi chú sang buổi bài học rồi xoá buổi kia.

Quy trình cho agent: `AGENTS.md` (bản đồ) và `docs/agent/them-bai-hoc.md` (các bước chi tiết). Harness được thiết kế thế nào và vì sao (có sơ đồ): mở `docs/harness.html`.

Làm thủ công (không dùng agent):

```bash
node tools/content.mjs status                        # inbox, buổi gần đây, câu thiếu đáp án
node tools/content.mjs new --date 2026-10-02 --title "Part 6: Câu nối" --parts 6
node tools/content.mjs attach 2026-10-02-part-6-cau-noi content/_inbox/btvn.pdf
# Tự viết bài tập (id "p6-tu-noi") và câu hỏi vào content/sessions/2026-10-02-part-6-cau-noi/session.json,
# chép cấu trúc từ content/examples/. Lệnh answers chỉ điền đáp án cho bài đã có trong session.json:
node tools/content.mjs answers 2026-10-02-part-6-cau-noi p6-tu-noi dap-an.txt
npm run check
```

`node tools/content.mjs help` liệt kê mọi lệnh.

## Cấu trúc

| Thư mục | Nội dung |
| --- | --- |
| `index.html`, `css/`, `js/` | Ứng dụng (vanilla JS, dạng mô-đun, mỗi tính năng một tệp tự đăng ký) |
| `content/` | Nội dung lớp do bạn hoặc agent thêm (nguồn) |
| `tai-lieu/` | Tệp gốc: PDF, audio, ảnh |
| `data/content.js` | Tự sinh từ `content/`, không sửa tay |
| `tools/` | Công cụ nội dung (đọc DOCX, PDF, Excel, PowerPoint; đối chiếu nguồn; đính kèm, điền đáp án, build), máy chủ SQLite (`server.mjs`), test, eval cho agent |
| `du-lieu/` | Dữ liệu học khi mở bằng `Nhip.cmd` (SQLite, tệp đính kèm, bản sao lưu hằng ngày); không vào git |
| `docs/` | Quyết định kiến trúc (ADR), cơ sở khoa học, quy trình cho agent (`docs/agent/`), tổng quan kiến trúc và vận hành (`docs/kien-truc.html`), giải thích harness (`docs/harness.html`) |

Trước khi phát triển tiếp, đọc `docs/kien-truc.html`: công nghệ, kiến trúc, cơ chế hoạt động, AI agent, cài đặt và những điểm cần biết. Thiết kế v2 (bóc tách tài liệu chắc chắn, giọng đọc và tốc độ, dữ liệu khi học nhiều ngày, luồng tải tài liệu qua MCP cho Claude Code, Claude Desktop, Codex, Cursor, FSRS và hình ảnh, kế hoạch tìm hiểu người dùng, lộ trình): `docs/thiet-ke-v2.html` và `docs/ADR-003-nhip-v2.md`; bản thử ở `docs/thu-nghiem/`. Bản trước: `docs/phat-trien-tiep.html`, ADR-002 (đã được thay thế).

Kiểm tra toàn bộ: `npm run check`. Không có dependency nào; công cụ nội dung cần Node ≥ 18, máy chủ SQLite cần Node ≥ 22.13 (test máy chủ tự bỏ qua với Node cũ hơn).

## Quyền riêng tư

Ứng dụng không gửi dữ liệu học đi đâu. Mặc định kết nối mạng chỉ có tải phông chữ từ Google Fonts (offline thì dùng phông hệ thống). Các kết nối còn lại chỉ xảy ra khi bạn bấm hoặc bật:

- giọng đọc trực tuyến của trình duyệt (tắt sẵn, chỉ từ đơn; Google hoặc Microsoft);
- tra từ điển trực tuyến và tìm phiên âm (Wiktionary, vi.wiktionary, Datamuse; chỉ từ tiếng Anh đang tra, chỉ khi mở bằng `Nhip.cmd`);
- trình phát YouTube nhúng của bài chép chính tả (chỉ sau khi bạn đồng ý; Google thấy địa chỉ IP của bạn, còn Nhịp chỉ lưu mã video và lời thoại bạn dán);
- tải bản ghi giọng và ảnh minh hoạ từ Wikimedia Commons, Openverse khi bạn nhờ trợ lý.

Video, âm thanh và tài liệu lớp của bạn không bao giờ được gửi đi đâu.
