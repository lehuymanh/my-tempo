# ADR-002: Dữ liệu học, bóc tách tài liệu, âm thanh từ vựng và kết nối Claude

**Status:** Superseded bởi `docs/ADR-003-nhip-v2.md` (25/09/2026). Chưa từng được chấp nhận; giữ lại để thấy lập luận ban đầu.
**Date:** 2026-09-24
**Deciders:** Người học (chủ dự án)

Giải thích đầy đủ, sơ đồ và kế hoạch tìm hiểu người dùng: `docs/phat-trien-tiep.html`. ADR này giữ phần quyết định.

## Context

- Dữ liệu học là một khối JSON trong localStorage khoá `nhip-toeic:data` (ADR-001). Đo trên máy (Edge, Chrome 153): trần **5.242.880 ký tự** cho cả nguồn gốc; mỗi lần lưu viết lại cả khối (8 ms ở 1 MB, 47 ms ở 5,2 MB). Trên `file://`, mọi tệp HTML cục bộ trong cùng trình duyệt dùng chung một kho; `navigator.storage.persist()` gần như không được cấp. AI agent không đọc được dữ liệu học.
- Bóc tách: DOCX được chương trình chuyển sang Markdown (`read`), PDF và ảnh do AI đọc bằng hình; AI gõ lại toàn bộ câu hỏi vào `session.json`; chương trình kiểm tra, điền đáp án (`answers`), đóng gói.
- Phát âm: dùng `speechSynthesis` của trình duyệt; mã hiện ưu tiên giọng trực tuyến (Aria) nên gửi từ ra ngoài và không đọc khi mất mạng.
- Claude: chỉ làm việc trên tệp dự án (AGENTS.md, skill, hook, quyền). Chạy không tương tác (`claude -p`) trên tài khoản này trả 403 (tổ chức tắt quyền dùng gói Claude), nên tự động hoá cần khoá API riêng.
- Ràng buộc giữ nguyên: một người học, laptop Windows, offline là chính, 0 thư viện, không gửi tài liệu lớp ra ngoài khi chưa được đồng ý.

## Decision

1. **Dữ liệu học, hai bước.** Bước 1: thay `TA.storage.main` bằng bộ lưu IndexedDB cùng giao diện (lưu cả khối như một bản ghi, rồi tách dần), chuyển dữ liệu một lần và giữ bản localStorage tới khi đọc lại thành công; tuỳ chọn tự sao lưu ra tệp qua File System Access. Bước 2 (khi làm tính năng AI): máy chủ cục bộ `tools/server.mjs` với `node:sqlite` có sẵn trong Node 24, tệp `du-lieu/nhip.db` (WAL, sao lưu hằng ngày bằng `backup()`), chỉ nghe `127.0.0.1`, kiểm tra Host và mã thông báo; ứng dụng ưu tiên API, không có thì dùng IndexedDB. Không dùng SQLite-WASM.
2. **Bóc tách lai.** Chương trình chép chữ và dựng bản nháp: `read` đọc PDF có chữ qua `pdftotext` có sẵn trong Git for Windows (chế độ mặc định, không `-layout`, báo trang scan); lệnh mới `extract` ra `.tmp/draft.json` với đề nguyên văn, lựa chọn, chỗ trống, đoạn Part 6, khoá tìm thấy, mọi `answer: null` và **cờ** cho chỗ cần phán đoán. AI xử lý cờ và viết phần cần hiểu. Đáp án chỉ vào qua `answers`. PDF scan, ảnh: AI đọc bằng hình như hiện nay.
3. **Âm thanh từ vựng do chương trình lấy.** Trường tuỳ chọn `audio`, `audioCredit` cho từ vựng; lệnh `node tools/content.mjs audio <session-id>`: bản ghi người thật từ Wiktionary/Wikimedia Commons (chỉ PD, CC0, CC BY, CC BY-SA, ghi tác giả, kiểm tra tệp), không có thì giọng Windows SAPI offline (WAV 16 kHz); lưu `tai-lieu/tu-vung/` kèm `_nguon.json`. Ứng dụng phát tệp, lỗi thì dùng giọng trình duyệt **trên máy** (giọng trực tuyến chỉ khi người học bật). Không tải từ Cambridge, Oxford.
4. **Kết nối Claude theo mức.** Mức 1 tệp hướng dẫn (đang có) → mức 2 MCP server stdio `tools/mcp-server.mjs` (0 thư viện) cho Claude Code đọc dữ liệu học (chỉ đọc) và gọi các lệnh nội dung đã kiểm tra → mức 3 máy chủ cục bộ gọi Claude API (khoá trong biến môi trường, không bao giờ trong trang; nhãn "do trợ lý đề xuất") → mức 4 tự động hoá theo lịch.

## Options Considered

### Dữ liệu học

| Phương án | Nhấp đúp còn chạy | Thư viện | Công sức | Ghi chú |
| --- | --- | --- | --- | --- |
| A. Giữ localStorage | Có | 0 | 0 | Trần 5 triệu ký tự, dễ mất, AI không thấy |
| B. IndexedDB | Có (đã thử) | 0 | 1–2 ngày | Hết trần; vẫn dễ mất khi xoá dữ liệu duyệt web |
| C. SQLite-WASM | Không thật sự (`file://` chặn OPFS, Worker, tải .wasm) | ~1 MB | 3–5 ngày | Cuối cùng vẫn lưu vào IndexedDB |
| D. Máy chủ + `node:sqlite` | Không, mở qua `127.0.0.1` | 0 | 3–5 ngày | 10.000 dòng ghi 11–14 ms, truy vấn 0,1 ms; AI đọc được; `node:sqlite` là release candidate |
| E. Tệp JSON (File System Access) | Có thể | 0 | 1 ngày | Chỉ Chromium, thường phải cho phép lại mỗi phiên |

### Bóc tách

| Phương án | Ưu | Nhược |
| --- | --- | --- |
| A. AI gõ lại hết (hiện nay) | Xử lý mọi dạng, kể cả scan | Tốn thời gian, dễ sai chính tả phần phải chép nguyên văn, khó kiểm thử |
| B. Chương trình nháp, AI duyệt | Chép từng chữ đúng (bản thử khớp 6/6 và 4/4 với lời giải mẫu S1, S2), kiểm thử được, ít token | 200–300 dòng mã; phụ thuộc `pdftotext`; heuristic phải để thành cờ |
| C. Chương trình làm hết | Offline, miễn phí | Không tóm tắt, không giải thích được; OCR Windows không có tiếng Việt, mất chỗ trống; dễ bịa đáp án |
| D. Claude API trong ứng dụng | Một nút bấm, đọc được scan | Khoá API trả tiền, cần mạng, gửi tài liệu lớp ra ngoài |

### Âm thanh

| Phương án | Ưu | Nhược |
| --- | --- | --- |
| Giọng trình duyệt trên máy | Không cần gì | Giọng máy, khác nhau giữa trình duyệt |
| Wikimedia Commons | Giọng người thật, 10/10 từ thử có bản ghi, có giấy phép | Cần mạng lúc chạy lệnh; phải ghi tác giả (CC BY-SA) |
| Giọng Windows SAPI | Offline, riêng tư, có sẵn | Giọng cũ, chỉ Windows |
| Giọng đám mây | Tự nhiên, rẻ | Tài khoản, khoá, gửi chữ ra ngoài |
| `dictionaryapi.dev` | Một lệnh gọi | Không ổn định (3/13 yêu cầu, 0/10 tệp thành công khi thử) |

### Kết nối Claude

| Mức | Cần | Chi phí |
| --- | --- | --- |
| 1. Tệp hướng dẫn | Claude Code | Trong gói Claude |
| 2. MCP server | Dữ liệu học trên đĩa | Trong gói Claude |
| 3. Claude API | Khoá API, giới hạn chi tiêu | ~3,15 USD/tháng (Haiku 4.5) đến ~6,30 USD (Sonnet 5) cho 30 lần/ngày, giá xem 2026-09-24 |
| 4. Tự động hoá | Khoá API hoặc tác vụ hẹn giờ của Claude Desktop | Theo lượng dùng |

## Trade-off Analysis

- Giữ "nhấp đúp là chạy" (ADR-001) mâu thuẫn với việc cho AI đọc dữ liệu học và có dữ liệu bền trên đĩa. Tách hai bước để có ích ngay (B) mà không khoá đường sang D.
- Chép nguyên văn là việc tất định, nên giao cho máy; phán đoán cần ngữ cảnh, nên giao cho AI; quy tắc "không bịa đáp án" giữ được nhờ bản nháp luôn `answer: null` và đáp án chỉ vào qua `answers`.
- Âm thanh không cần AI: chương trình chạy được cả khi Claude không chạy nền được (403).
- Mỗi mức kết nối Claude tăng khả năng cá nhân hoá nhưng tăng rủi ro dữ liệu và chi phí; MCP chỉ đọc là bước có tỉ lệ lợi ích/rủi ro tốt nhất.

## Consequences

- **Dễ hơn:** không còn trần 5 MB; AI tạo bài luyện từ lỗi sai thật; phát âm offline và riêng tư; bóc tách ít sai chính tả hơn và kiểm thử được.
- **Khó hơn:** bước 2 cần một tiến trình chạy nền và trình khởi động; phải chuyển dữ liệu khi đổi nguồn gốc; thêm bề mặt bảo mật (cổng cục bộ, khoá API).
- **Cần xem lại:** ADR-001 (không máy chủ) và ranh giới "không dịch vụ" trong `AGENTS.md` khi làm bước 2; mức ổn định của `node:sqlite` (release candidate từ v24.15.0); giá và vòng đời model khi làm mức 3.

## Action Items

1. [ ] Giai đoạn 0: ưu tiên giọng trên máy trong `TA.ui.speak`; nhắc kèm tệp đính kèm khi sao lưu; cảnh báo khi dùng quá 60% hạn mức localStorage.
2. [ ] Tìm hiểu người dùng 2 tuần (phân tích tài liệu thật, nhật ký, số liệu ứng dụng, thử 3 luồng, phỏng vấn) trước khi chốt thứ tự giai đoạn 1–3.
3. [ ] Giai đoạn 1: bộ lưu IndexedDB + test; `read` cho PDF; lệnh `extract` + test so với lời giải mẫu S1, S2; lệnh `audio` + trường `audio`, `audioCredit` + đồng bộ + test.
4. [ ] Giai đoạn 2 (cần đồng ý): `tools/server.mjs` + `node:sqlite` + `Nhip.cmd`; `tools/mcp-server.mjs` chỉ đọc + `.mcp.json`; cập nhật ADR-001, AGENTS.md.
5. [ ] Giai đoạn 3 (tuỳ chọn, cần khoá API): tính năng AI trong ứng dụng, giới hạn chi tiêu.
6. [ ] Sau mỗi giai đoạn: `npm run check`, eval S1 và S4 bằng agent mới.
