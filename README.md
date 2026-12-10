# Nhịp — Sổ học TOEIC (`v2.2.2`)

Sổ học cá nhân trọn vẹn **4 kỹ năng TOEIC (Listening · Reading · Speaking · Writing)** chạy hoàn toàn trên máy của bạn: **lịch buổi học**, ghi chú Cornell, **từ vựng FSRS-6** (kèm **Bộ từ gốc TOEIC (400 từ)** offline và nhập CSV/TSV/Anki), bài tập Part 1–7, nghe chép chính tả, phòng thi thử 100/200 câu, **Mistake Drill**, **phòng luyện & tự học Nói & Viết (`#/sw`)**, và **ROI Coach** tổng hợp 4 kỹ năng. Thiết kế dựa trên các nguyên tắc học có bằng chứng (xem trang **Phương pháp** trong ứng dụng hoặc `docs/khoa-hoc-hoc-tap.md`).

Xem lịch sử thay đổi chi tiết tại [CHANGELOG.md](CHANGELOG.md).

## Điểm mới ở bản `2.2.2`

- **Không mất việc đang làm ở Nói & Viết:** tải video lên, link YouTube, tên đề, tệp Writing đang chọn còn nguyên khi đổi tab con hay rời trang rồi quay lại.
- **Chấm qua "Sao chép lời nhắn" theo đủ quy tắc** nhờ công cụ MCP `get_grading_guide`; chấm lại sau khi dừng giữa chừng chỉ chấm câu còn thiếu.
- **Nhãn trung thực:** "Bộ từ gốc TOEIC (400 từ)"; nút **Tìm ảnh** đặt cạnh "Tra từ điển"; lỗi mạng báo bằng tiếng Việt.

## Bản `2.2.1` (rà soát bảo mật)

- **Xoá dữ liệu đúng như nút nói:** chế độ máy chủ hỏi xoá thêm bài Nói & Viết, bản sao lưu hay không; giữ sao lưu thì Nhịp ghi một bản ngay trước khi xoá.
- **An toàn hơn khi mở trang lạ cùng trình duyệt:** chính sách bảo mật nội dung (CSP) đầy đủ, liên kết trong `tai-lieu/` trỏ ra ngoài không được phục vụ, máy chủ tĩnh `tools/serve.mjs` không còn lộ `du-lieu/`.
- **Trình cài Nói & Viết** tải `uv` bản ghim và kiểm SHA-256 thay cho chạy script tải từ mạng; GitHub Actions ghim SHA.
- Màn Từ điển Hình ảnh khi chưa nạp sách không còn chữ `undefined`; chi tiết ở [SECURITY.md](SECURITY.md) và [báo cáo rà soát](docs/bao-cao-pentest-2026-12-10.md).

## Bản `2.2.0`

- **Speaking:** thêm đề từ link YouTube bạn tự dán, bài mẫu vừa giờ nói tự nhiên kèm cụm thay thế, số đo độ trôi chảy; micro mất tiếng (tai nghe ngắt) được phát hiện và cho làm lại câu.
- **Từ điển Hình ảnh 4800 TOEIC** (`#/visual-dict`, Stage 01, từ sách PDF của chính bạn) và **Từ điển học tập TOEIC** có cấu trúc (nghĩa, giải thích, ví dụ song ngữ, cụm từ, lưu ý dùng; 100 từ TSL đầu tiên).
- **Bền hơn:** thay đổi lưu lỗi được giữ và tự gửi lại, gõ tiếng Việt bằng bộ gõ không còn lưu chữ gõ dở, máy chủ không sập khi huỷ tải tệp, sao lưu trước khi nhập không bị ghi đè; hơn 80 lỗi tìm được qua rà soát mã và thử nghiệm bằng 17 chân dung người học đã được sửa.
- **Giao diện máy tính mượt, phòng thi tĩnh hoàn toàn** (audit UX).

## Bản `2.1.0`

- **Cài ít thao tác, có cả macOS:** Windows nhấp đúp `Cai-dat-Nhip.cmd` (gói kèm Node.js; thiếu thì tự tải, kiểm SHA-256); macOS chạy `Cai-dat-Nhip.command`, trình cài tự tải Node.js và tạo ứng dụng **Nhịp TOEIC** trong `~/Applications`.
- **Bấm biểu tượng là mở, không chạy mãi:** không còn cửa sổ dòng lệnh phải giữ; đóng mọi trang Nhịp thì khoảng 2 phút sau Nhịp tự tắt (chờ nếu Nói & Viết đang chấm bài).
- **Gỡ như mọi ứng dụng:** Windows gỡ trong *Cài đặt → Ứng dụng*, macOS bằng ứng dụng **Gỡ cài đặt Nhịp TOEIC**; chọn giữ dữ liệu học hoặc gỡ sạch (dữ liệu học vào Thùng rác, khôi phục được).

## Tính năng chính (từ bản `2.0.0`)

- **Đủ 4 kỹ năng L/R/S/W & ROI Coach:** Trang chủ và trang **Tiến độ** (`#/progress`) tổng hợp điểm ước tính Listening (`/495`), Reading (`/495`), Speaking (`/200`), Writing (`/200`), gợi ý 1–2 việc tăng điểm hiệu quả nhất hôm nay và tạo **Tổng kết tuần cục bộ (Weekly Digest)**.
- **Vòng tự học hằng ngày mượt hơn:**
  - **Mistake Drill (`#/mistakes`):** phiên ôn xoáy 5–10 câu sai; đúng ở 2 ngày khác nhau mới đánh dấu "Đã vững".
  - **Bộ từ gốc TOEIC (400 từ) & Nhập CSV/TSV/Anki (`#/vocab`):** 10 Stage × 40 từ trọng tâm (mỗi từ có từ loại và nghĩa ngắn, phiên âm bổ sung từ lõi từ điển offline 11.420 từ; chưa có ảnh, ví dụ riêng), cùng trình nhập bảng xem trước cột và giữ nguyên tiến độ FSRS-6. Danh sách chọn theo sách *4800 Visual TOEIC Words*, nhưng sách đó là sách riêng của bạn (xem ở Từ điển Hình ảnh), không đi kèm Nhịp.
  - **Bôi đen tạo thẻ & Ghi chú 1 dòng:** tạo thẻ từ vựng và ghi mẹo tránh bẫy ngay tại màn xem lại bài tập, đề thi thử, chép chính tả và bài mẫu Nói & Viết.
  - **Audio Loop A–B (`0,75× · 1× · 1,15×`):** lặp đoạn khó trong chép chính tả, bài tập nghe và màn xem lại đề thi thử (tắt hoàn toàn khi thi thật).
- **Nói & Viết (`#/sw`) & Tự học không cần AI:** mở bằng `Nhip.cmd` để luyện Speaking (`Q1–Q11`, thu âm 16 kHz) và Writing (`Q1–Q8`), **đánh mốc video trực quan (`#/sw/marker/:id`)**, kéo từ vựng đang học vào lúc luyện tập (Passive → Active), tự rà theo 8 rubric ETS hoặc chấm qua trợ lý AI (`toeic-speaking` MCP).
- **Từ điển chuẩn, chép chính tả & phòng thi thử:** tra từ offline (IPA Mỹ/Anh kiểm chéo CMUdict/Britfone, dạng từ, họ từ, CEFR), nghe chép từng câu từ bài nghe/video/YouTube, thi thử 100/200 câu trên máy hoặc dựng đề từ PDF, khoá đáp án, CSV/XLSX.
- **An toàn sao lưu:** tự sao lưu SQLite mỗi ngày, xuất/nhập bản sao lưu, và tuỳ chọn **sao lưu vào thư mục đồng bộ đám mây trên máy** (OneDrive/Google Drive… do bạn chọn).

## Mở và cài đặt ứng dụng

**Cài trên Windows (khuyên dùng, không cần cài Node trước):**

1. Tải `Nhip-…-windows-x64.zip` tại trang [Releases](https://github.com/lehuymanh/TOEIC_GRADER/releases) và giải nén.
2. Nhấp đúp **`Cai-dat-Nhip.cmd`**: cài vào `%LOCALAPPDATA%\Programs\Nhip`, tạo lối tắt **"Nhịp TOEIC"** (Desktop, Start Menu) và mục **Nhịp TOEIC** trong *Cài đặt → Ứng dụng*; xong thì tự mở Nhịp. Gói không kèm Node.js (`-khong-node`) thì trình cài tự tải Node.js 24 LTS từ nodejs.org (kiểm SHA-256).
   - Cập nhật: chạy trình cài của bản mới; Nhịp đang mở thì trình cài tự tắt nó; dữ liệu học (`du-lieu/`) và bài học (`content/sessions/`) được giữ nguyên.
   - Máy từng cài TOEIC Grader bản cũ (`%LOCALAPPDATA%\toeic-grader`): trình cài tự sao chép dữ liệu Nói & Viết cũ sang `du-lieu\noi-viet\` (không sửa hay xoá bản gốc).
3. **Tuỳ chọn bật Nói & Viết:** nhấp đúp **`Cai-dat-Noi-Viet.cmd`** (tự cài `uv` & Python 3.12 vào `engine\.venv`), rồi bấm **Kiểm tra lại** trong `#/sw`.

**Cài trên macOS:** tải `Nhip-…-macos.zip`, mở Terminal, gõ `bash ` rồi kéo tệp **`Cai-dat-Nhip.command`** vào, nhấn Enter. Trình cài tự tải Node.js (nodejs.org, kiểm SHA-256), cài vào `~/Nhip`, tạo ứng dụng **Nhịp TOEIC** và **Gỡ cài đặt Nhịp TOEIC** trong `~/Applications` (Launchpad, Spotlight). Nói & Viết: `bash ~/Nhip/Cai-dat-Noi-Viet.command`.

**Mở, tắt, gỡ:** bấm biểu tượng **Nhịp TOEIC** là trình duyệt mở Nhịp (không cửa sổ dòng lệnh nào ở lại); đóng mọi thẻ Nhịp thì khoảng 2 phút sau Nhịp tự tắt (chờ nếu đang chấm bài Nói & Viết). Gỡ: *Cài đặt → Ứng dụng → Nhịp TOEIC* (Windows) hoặc ứng dụng **Gỡ cài đặt Nhịp TOEIC** (macOS); hộp thoại hỏi giữ dữ liệu học, gỡ sạch (dữ liệu học vào Thùng rác, khôi phục được) hay huỷ. Trình gỡ chỉ xoá trong thư mục cài của Nhịp.

**Chạy từ mã nguồn:** cài [Node.js 24 LTS](https://nodejs.org) rồi nhấp đúp **`Nhip.cmd`** (Windows) hoặc chạy `node tools/launch.mjs`. Nhịp mở tại http://127.0.0.1:5180 và tự tắt khi đóng mọi thẻ; dữ liệu học lưu trong `du-lieu/nhip.db` (SQLite) và `du-lieu/noi-viet/`. Chạy máy chủ ở chế độ phát triển (không tự tắt): `node tools/server.mjs`.

**Kiểm thử cài đặt:** `node tools/install-e2e.mjs` (an toàn trên máy thật) chạy trọn vòng cài → mở → kiểm thử tính năng qua trình duyệt → cập nhật → gỡ; workflow **Kiểm thử cài đặt** chạy nó trên máy Windows và macOS của GitHub Actions.

**Mở nhanh không cần máy chủ (chỉ L/R/Từ vựng):** nhấp đúp **`index.html`** (Edge, Chrome hoặc Firefox). Dữ liệu nằm trong trình duyệt; nên vào **Cài đặt → Dữ liệu → Xuất sao lưu** hằng tuần.

**Hướng dẫn sử dụng đầy đủ:** mở **`huong-dan.html`** (hoặc menu ⋯ → *Hướng dẫn sử dụng* trong ứng dụng).

## Dùng thế nào (5 phút đầu)

1. **Cài đặt**: đặt điểm mục tiêu (kể cả Speaking/Writing), ngày thi, lịch lớp (vd. T2–T4–T6, 19:00) → **Tạo lịch buổi học**; tuỳ chọn chọn thư mục sao lưu đồng bộ trên máy.
2. **Trước & sau buổi học**: mở buổi trên **Lịch học** viết mục tiêu; ghi chú Cornell, thêm từ mới (hoặc nạp 1 Stage của **Bộ từ gốc TOEIC (400 từ)**), làm bài tập, chép chính tả và tự đánh giá cuối buổi.
3. **Mỗi ngày**: mở **Trang chủ** xem gợi ý từ **ROI Coach**, **Ôn tập** thẻ FSRS đến hạn, vào **Mistake Drill** (`#/mistakes`) xử lý câu hay sai, hoặc luyện thêm **Nói & Viết** tại `#/sw`.
4. **Phím tắt chính**: `Ctrl K` (hoặc `/`) tìm nhanh; `Alt M` tra từ nhanh; khi ôn thẻ `Space` lật, `1`–`4` chấm điểm; khi làm bài `A`–`D` chọn, `S` chắc chắn, `Enter` kiểm tra. Bảng đầy đủ: [Phím tắt](huong-dan.html#phim-tat).

Muốn xem thử trước: bấm **Xem thử với dữ liệu mẫu** ở trang chủ. Xoá dữ liệu mẫu trong Cài đặt.

## Nhờ agent thêm bài học & chấm Nói & Viết

Thả tài liệu lớp (BTVN.docx, PDF, ảnh chụp đề, danh sách từ…) vào `content/_inbox/`, rồi nhờ Claude Code:

```
/them-bai-hoc buổi 02/10, tài liệu trong content/_inbox
```

Agent đọc tài liệu, tạo `content/sessions/<ngày>-<chủ-đề>/` gồm bài học, từ vựng, bài tập, chép tệp gốc sang `tai-lieu/`, kiểm tra và đóng gói vào `data/content.js`. Agent không bịa đáp án và không tự xoá tệp trong `content/_inbox/`.

Quy trình cho agent: `AGENTS.md` (bản đồ), `docs/agent/them-bai-hoc.md` (thêm bài học), `docs/agent/noi-viet.md` (Nói & Viết với MCP `toeic-speaking`). Làm thủ công: chạy `node tools/content.mjs help`.

## Cấu trúc

| Thư mục / tệp | Nội dung |
| --- | --- |
| `index.html`, `css/`, `js/` | Ứng dụng web tĩnh (script cổ điển `window.TA`, mỗi tính năng tự đăng ký qua `TA.registry`) |
| `engine/` | Bộ máy Nói & Viết thuần JSON API + MCP (Python 3.12, chạy ngầm qua `tools/server.mjs`) |
| `content/` | Nội dung lớp do bạn hoặc agent thêm (`sessions/`, `_inbox/`, `examples/`, `schema/`) |
| `tai-lieu/` | Tệp gốc: PDF, audio, video, ảnh |
| `data/` | `content.js` tự sinh từ `content/` (không sửa tay); `tu-dien-loi.js` lõi từ điển offline |
| `tools/` | Công cụ nội dung (`content.mjs`), máy chủ SQLite (`server.mjs`), MCP (`mcp-server.mjs`), trình cài & đóng gói (`install.mjs`, `package.mjs`), test & eval |
| `du-lieu/` | Dữ liệu học khi mở bằng `Nhip.cmd` (`nhip.db`, `noi-viet/`, tệp đính kèm, sao lưu hằng ngày); không vào git |
| `Cai-dat-Noi-Viet.cmd` | Cài một chạm `uv` & Python 3.12 cho bộ máy Nói & Viết trên Windows |
| `docs/`, `CHANGELOG.md` | Quyết định kiến trúc (ADR), lộ trình v5, cơ sở khoa học, quy trình cho agent và lịch sử phiên bản |

Kiểm tra toàn bộ: `npm run check` (thêm `-- --engine` để chạy cả test Python của `engine/`). Đóng gói Windows: `npm run package` (hoặc gắn tag `v*` cho GitHub Actions).

## Quyền riêng tư

Ứng dụng không gửi dữ liệu học hay bài nói/viết của bạn đi đâu. Máy chủ cục bộ chỉ nghe trên `127.0.0.1` với kiểm tra `Host`, `Origin` và khoá `X-Engine-Key`. Mặc định kết nối mạng chỉ có tải phông chữ từ Google Fonts (offline thì dùng phông hệ thống). Các kết nối khác chỉ chạy khi bạn chủ động bật/bấm:

- `Alt M`: tra nhanh Merriam-Webster trong một cửa sổ nhỏ (cần mạng, chỉ từ tra được gửi đi)
- giọng đọc trực tuyến của trình duyệt (tắt sẵn, chỉ từ đơn);
- tra từ điển / phiên âm / ảnh minh hoạ / bản ghi từ (`--online`, Wiktionary, Datamuse, Wikimedia Commons, Openverse — chỉ gửi từ tiếng Anh cần tra);
- trình phát YouTube nhúng của bài chép chính tả (sau khi bạn đồng ý; chỉ lưu mã video và lời thoại bạn dán);
- tải video đề Speaking từ link YouTube bạn tự dán ở trang Nói & Viết (yt-dlp; không đọc dữ liệu đăng nhập trình duyệt), và nút Cài/Cập nhật trình tải YouTube (tải gói từ PyPI);
- chấm điểm Nói & Viết bằng API hoặc MCP (chỉ gửi bài làm của phiên bạn chọn chấm);
- lần đầu phân tích bài Nói: tải mô hình nhận dạng giọng nói (HuggingFace), sau đó chạy offline;
- trình cài: tải Node.js (nodejs.org), `uv` (bản phát hành GitHub của astral-sh) và thư viện Python (PyPI), đều theo phiên bản ghim, kiểm SHA-256 hoặc tệp khoá `engine/uv.lock`.

Báo lỗi bảo mật và những gì Nhịp bảo đảm: [SECURITY.md](SECURITY.md).

Video, âm thanh và tài liệu lớp của bạn luôn nằm trên máy của bạn.
