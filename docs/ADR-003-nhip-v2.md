# ADR-003: Nhịp v2 (tiếp nhận tài liệu, giọng đọc, dữ liệu học, kết nối AI, ôn từ và hình ảnh)

**Status:** Accepted một phần (2026-09-25): người học đồng ý "làm hết" và chọn Node + SQLite. Đã làm giai đoạn 0, 1, 2, phần chính của giai đoạn 3 (MCP, trang Gửi tài liệu, Chờ duyệt) và phần lớn giai đoạn 4.
**Date:** 2026-09-25
**Deciders:** Người học (chủ dự án)
**Thay thế:** ADR-002 (chưa từng được chấp nhận). **Sửa đổi:** ADR-001 ở hai điểm: MCP không còn bị loại; ranh giới "không thêm dịch vụ" cần viết lại khi làm giai đoạn 3.

Giải thích đầy đủ, số đo, sơ đồ, kế hoạch tìm hiểu người dùng và lộ trình: `docs/thiet-ke-v2.html`. Bản thử (chưa nạp vào ứng dụng): `docs/thu-nghiem/2026-09-25/`.

## Context

Người học yêu cầu:
1. Bóc tách chắc chắn: OCR, bảng biểu, Word/Excel/PowerPoint, PDF.
2. Giọng đọc từ vựng: chỉnh được tốc độ, rõ, chuẩn, hợp lệ bản quyền, cài đặt đơn giản, chạy trên Chrome.
3. Dữ liệu không chậm khi học nhiều ngày; gọn, dễ triển khai.
4. Luồng tải tài liệu qua MCP cho Claude Code, Claude Desktop, Codex, Cursor: đơn giản, hiệu quả, tiết kiệm; có giao diện chung cho người học và giáo viên.
5. Thuật toán ôn từ tốt, và hình ảnh cho thẻ nếu gọn nhẹ.

Năm nhánh nghiên cứu ngày 2026-09-25 đo trên chính laptop này (Windows 11 25H2, Core Ultra 7 255H, Chrome và Edge 153, Node 24.19, Office 365, `pdftotext` xpdf 4.06 kèm Git for Windows). Tài liệu thử đều tự soạn.

- **Bóc tách, đo được:**
  - `pdftotext` chế độ mặc định chép 100% câu, lựa chọn, chỗ trống và 15/15 đáp án của bộ đề thử, đọc đúng trang hai cột. `-table` kèm bộ đọc 60 dòng dựng lại 50/50 ô bảng, kể cả bảng vắt trang.
  - `docx.mjs` đạt mọi kiểm tra trên DOCX do Word tạo. Bản thử XLSX, PPTX đạt 15/15 ca khó. `.doc`, `.xls`, `.ppt` đổi qua Office COM cho Markdown giống hệt bản mới.
  - OCR Windows chỉ có en-US: 0% dấu tiếng Việt, 0/8 chỗ trống, nhưng đúng 97–99,6% từ tiếng Anh trên scan sạch, có toạ độ từng từ.
  - Claude đọc ảnh:
    - Opus và Sonnet gần như hoàn hảo trên scan sạch, nhưng trên ảnh mờ "sửa hộ" lỗi của giáo viên: giữ 6/8 và 5/8 lỗi cài sẵn.
    - Haiku giữ 1/8, đổi nghĩa tiếng Việt và sai 2 chữ cái đáp án mà không báo.
  - Công cụ Read của Claude Code không đọc PDF theo trang được vì thiếu `pdftoppm`.
- **Giọng đọc, đo được:**
  - Chromium quy đổi `rate` thành nấc SAPI nguyên (int(10·log10 rate), mỗi nấc ≈ ×1,116), nên `rate = 0.92` hiện tại đọc đúng 1,00×.
  - Chrome có 3 giọng trên máy và 19 giọng Google trực tuyến; Edge có 3 giọng trên máy và 321 giọng Online (Natural).
  - Wikimedia có bản ghi cho 29/30 từ TOEIC thử: Mỹ 18/30, Anh 17/30, Úc và Canada 0. Giấy phép đều là CC0, CC BY-SA hoặc PD.
  - Media Foundation có sẵn trong Windows mã hoá AAC (WAV 247 KB thành 23,7 KB).
- **Dữ liệu:** xem Decision 3.
- **MCP và các client** (tài liệu tháng 9/2026, kèm đo):
  - Claude Code, Claude Desktop, Codex, Cursor, VS Code đều chạy MCP stdio. Codex không hỗ trợ MCP prompts.
  - Không client nào tự chạy một lượt AI khi có tệp mới nếu chỉ dùng gói thuê bao.
  - Tác vụ trên máy của Claude Desktop (Routines → Local) chạy bằng gói thuê bao. Chưa rõ lỗi 403 "tổ chức tắt quyền chạy nền" có chặn loại tác vụ này không.
  - Trên Chrome và Edge 153, trang mở bằng nhấp đúp có File System Access, và chèn lại `data/content.js` là đọc lại tệp từ đĩa. Trang đó gọi được `127.0.0.1` mà không có lời hỏi và gửi `Origin: null`.
  - Bản thử MCP stdio 0 thư viện: 29/29 kiểm tra đạt.
- **Ôn từ** (tài liệu kèm đo):
  - srs-benchmark (khoảng 10.000 người dùng Anki, 350 triệu lượt ôn), log loss: FSRS-6 0,346 (tham số mặc định 0,366), SM-2 0,722, HLR 0,469.
  - Anki 26.09 vẫn để SM-2 làm mặc định.
  - Bản thử `fsrs.js` 220 dòng đạt 34/34 kiểm tra, gồm 28 bộ số kiểm thử chính thức.
  - Mô phỏng 15 từ mới/ngày: FSRS với r = 0,9 ôn ít hơn SM-2 khoảng 8–11% ở cùng mức nhớ.
- **Hình ảnh:**
  - Ảnh kèm nghĩa giúp nhớ ở bài kiểm tra ngay (g ≈ 0,33), không rõ ở bài kiểm tra muộn, và làm người học tự tin quá mức.
  - Tìm tự động chỉ có ảnh hợp cho 5/15 từ TOEIC thử.
- **Ràng buộc giữ nguyên:**
  - Một người học, laptop Windows, mở bằng nhấp đúp, 0 thư viện trong ứng dụng.
  - Không bịa đáp án.
  - Không gửi tài liệu lớp ra ngoài, trừ nhà cung cấp AI người học đã chọn.
  - Không đưa dữ liệu cá nhân (email, tên) vào bất kỳ yêu cầu mạng nào.

## Decision

1. **Tiếp nhận tài liệu theo nguyên tắc "máy chép, AI hiểu, máy đối chiếu, người duyệt cờ".**
   - Chương trình chép mọi tệp có chữ vào một định dạng trích xuất chung (`nhip-extraction/0.1`: khối, bảng, ảnh, trang, dấu vân tay tệp, cờ):
     - DOCX qua `docx.mjs`;
     - XLSX, PPTX qua bộ đọc mới;
     - PDF có chữ qua `pdftotext` ba chế độ (mặc định, `-raw`, `-table`);
     - `.doc`, `.xls`, `.ppt` đổi qua Office COM trong tiến trình con, có giới hạn thời gian, từ chối khi PowerPoint đang mở.
   - AI chỉ đọc hình (scan, ảnh chụp, bảng viết, ảnh trong tài liệu) và làm phần cần hiểu.
     - Chép ảnh dùng Opus hoặc Sonnet; không dùng Haiku cho khoá đáp án và chữ Việt.
     - Trang PDF được cắt thành ảnh bằng Windows.Data.Pdf.
   - Lệnh mới `verify`: đối chiếu nguồn và kiểm cấu trúc cho mọi thứ AI ghi vào `session.json`.
     - Đối chiếu nguồn: khớp nguyên văn, khớp bộ khung, hoặc khớp gần đúng với nguồn OCR.
     - Kiểm cấu trúc: số câu, số lựa chọn, chỗ trống, số đáp án.
     - Với ảnh: đối chiếu hai lần đọc (AI và OCR Windows theo toạ độ).
     - Đáp án đọc từ ảnh luôn cần người học xác nhận.
   - Bộ đề vàng và ngưỡng đạt chạy trong `npm run check`; thêm 4 kịch bản eval cho agent.
2. **Giọng đọc ba lớp, tốc độ quy đổi theo nguồn.**
   - Từ đơn: bản ghi người thật từ Wikimedia Commons, chỉ nhận PD, CC0, CC BY, CC BY-SA. Lệnh `node tools/content.mjs audio <session-id>`:
     - cắt khoảng lặng, cân âm lượng về −20 dBFS, lưu AAC bằng Media Foundation;
     - ghi công vào `tai-lieu/tu-vung/_nguon.json` và trường `audio`, `audioCredit`;
     - dùng User-Agent chung, không dữ liệu cá nhân, tối đa 10 yêu cầu/phút, gom theo lô.
   - Câu ví dụ và từ thiếu bản ghi: giọng Windows trên máy.
   - Mức tốc độ 0,6 / 0,8 / 1,0 / 1,2 được quy đổi theo nguồn:
     - tệp dùng `playbackRate`;
     - giọng Windows gửi `rate` 0,28 / 0,56 / 1 / 1,78, tức nấc −5 / −2 / 0 / +2;
     - nút "Nghe chậm" là 0,6×.
   - Giọng trực tuyến tắt sẵn; nếu bật thì chỉ dùng cho từ đơn. Chọn giọng theo `lang` và `localService`, không theo tên.
   - Tuỳ chọn, cần duyệt: Kokoro-82M tạo sẵn tệp câu.
3. **Dữ liệu học: máy chủ cục bộ Node + `node:sqlite` (người học đã chọn, đã làm).**
   - Vì sao: kho hiện tại (`localStorage`, lưu cả khối) **vượt trần 5 MB ở khoảng buổi 76, tức 5,8 tháng** học 3 buổi/tuần; từ đó mọi lần lưu lỗi và việc học mới mất khi tải lại. Mỗi lần lưu đã là tác vụ dài (> 50 ms) từ N ≤ 50 buổi (ĐO, mô phỏng 1000 buổi).
   - `Nhip.cmd` (nhấp đúp) chạy `node tools/server.mjs --open`: phục vụ ứng dụng ở `http://127.0.0.1:5180`, dữ liệu trong `du-lieu/nhip.db` (WAL), tệp đính kèm trong `du-lieu/tep/<sha256>`. 0 thư viện; Node ≥ 22.13 (máy này 24).
   - Bảng: `sessions`, `cards`, `exercises`, `mistakes`, `review_log` (không còn giới hạn 5.000; khoá `UNIQUE(t, card_id, grade)` để gửi lại không nhân đôi), `daily`, `meta`, `files`, `changes`.
   - Trang giữ nguyên mô hình "trạng thái trong bộ nhớ": `TA.store.update` đưa hàm sửa một Proxy (`js/core/remote.js`), đánh dấu đúng bản ghi đổi; 350 ms sau gửi `POST /api/tx {ops}` (một giao dịch). Một lượt quét dấu vân tay (FNV-1a) lúc rảnh bắt các thay đổi đi ngoài `update`.
   - ĐO: chấm một thẻ chặn giao diện 0,1–0,9 ms, giao dịch SQLite 0,09–0,34 ms, **không tăng theo số buổi**; trạng thái dựng lại từ CSDL khớp 100% với bộ nhớ ở 5 cỡ dữ liệu.
   - An toàn: chỉ nghe 127.0.0.1; sai `Host` → 421; `Origin` lạ hoặc `null` → 403; thiếu cookie `nhip_token` (HttpOnly, SameSite=Strict) → 401; ghi thiếu `X-Nhip: 1` → 403; thân không phải JSON → 415. Tệp tải về có CSP `sandbox`.
   - Sao lưu: `VACUUM INTO du-lieu/sao-luu/nhip-<ngày>.db` lần ghi đầu mỗi ngày, giữ 14 bản. "Xuất sao lưu" JSON vẫn giữ nguyên, và là đường chuyển dữ liệu từ `index.html` sang.
   - Mở bằng `index.html` (`file://`) vẫn chạy như cũ (localStorage + IndexedDB); Cài đặt → Dữ liệu khuyên chuyển sang `Nhip.cmd`.
4. **Kết nối AI qua MCP mỏng, một cú nhấp, người học duyệt.**
   - `tools/mcp-server.mjs`: stdio, 0 thư viện, chỉ gọi `tools/lib`.
     - 8 công cụ: `nhip_status`, `nhip_list_sessions`, `nhip_get_session`, `nhip_read_material`, `nhip_create_session`, `nhip_save_draft`, `nhip_set_answers`, `nhip_publish`. Không có công cụ xoá.
     - Đáp án chỉ vào qua `nhip_set_answers`, không có tuỳ chọn ghi đè.
     - 3 prompt; tài nguyên là schema, mẫu, ví dụ, quy trình theo mục.
     - Kết quả có `message` và `next[]`; khối text là đúng JSON của `structuredContent`.
   - Cấu hình theo dự án: `.mcp.json`, `.cursor/mcp.json`, `.codex/config.toml`. Skill chép sang `.agents/skills/`. Claude Desktop dùng gói `.mcpb`. Lệnh `setup-ai` mặc định chỉ xem trước.
   - Ứng dụng:
     - trang "Tải lên" dùng File System Access, ghi vào `content/_inbox/<ngày>/`;
     - nút "Chạy bằng…" (sao chép lệnh, deep link Claude Code, "Run now" của Claude Desktop);
     - tự nạp `data/content.js` khi quay lại tab; màn hình "Chờ duyệt";
     - nút "Xuất cho trợ lý" ghi lỗi sai đã tổng hợp vào `du-lieu/tien-do-<ngày>.json` cho công cụ chỉ đọc `nhip_learner_insights`.
   - Mẫu bài học 7 phần có kiểm tra:
     1. tóm tắt;
     2. trọng tâm;
     3. từ vựng;
     4. bài về nhà chép nguyên văn;
     5. luyện thêm từ lỗi sai, có nhãn trợ lý;
     6. tự kiểm tra;
     7. lịch ôn.
   - Schema thêm `origin` và `flags`.
   - Giáo viên: gói `.nhip` (ZIP có bảng kê, dấu vân tay) xuất và nhập; không có máy chủ đám mây.
   - Tự động không khoá API: tác vụ trên máy của Claude Desktop, sau khi thử "Run now".
5. **Ôn từ bằng FSRS-6.**
   - Dùng 21 tham số mặc định, mục tiêu nhớ 0,90 (chỉnh 0,85–0,95); giữ SM-2 để chọn lại.
   - Chuyển thẻ:
     - giữ ngày đến hạn;
     - phát lại `reviewLog` nếu đủ, không thì suy từ ease và khoảng ôn (cầu nối SM-2 của fsrs-rs);
     - nâng giới hạn nhật ký khi có IndexedDB.
   - Thẻ:
     - Anh → Việt mặc định;
     - Việt → Anh là thẻ riêng tuỳ chọn;
     - thêm nghe → nghĩa, điền chỗ trống/cụm từ, dạng từ;
     - tối đa 2 thẻ mỗi từ;
     - 2 nút Quên/Nhớ mặc định;
     - thẻ quên chèn lại sau 5–10 thẻ.
   - Tối ưu tham số bằng công cụ Node sau khoảng 1.000 lượt ôn.
6. **Hình ảnh đúng chỗ.**
   - Chỉ cho từ cụ thể, ở mặt sau thẻ.
   - Nguồn:
     - ảnh người học tự thêm (IndexedDB);
     - Wikimedia Commons: ảnh thu nhỏ 330 px, trường `image` và `imageCredit`, tệp trong `tai-lieu/tu-vung/img/`;
     - Openverse làm dự phòng.
   - Emoji là tuỳ chọn. Không dùng Unsplash. Không lưu ảnh trong localStorage.

## Options Considered

### 1. Tiếp nhận tài liệu

| Phương án | Độ phức tạp | Chi phí | Độ chính xác | Ghi chú |
| --- | --- | --- | --- | --- |
| A. AI đọc và gõ lại mọi thứ (hiện nay) | Thấp | Cao nhất (Sonnet 5 khoảng 1,39 USD/buổi) | Tốt trên ảnh rõ; "sửa hộ" trên ảnh mờ; không kiểm chứng được | Không có lớp kiểm |
| **B. Chương trình chép trước, AI hiểu, máy đối chiếu (chọn)** | Vừa (khoảng 600 dòng) | Khoảng 0,64 USD/buổi (−54%) | 100% với tệp có chữ; ảnh có hai lần đọc và cờ | 0 thư viện |
| C. OCR cục bộ làm hết (Tesseract, PaddleOCR) | Cao, phải cài | 0 | Mất chỗ trống; tiếng Việt kém; không hiểu cấu trúc | Chỉ nên làm nhân chứng thứ hai |
| D. Dịch vụ đám mây (Azure DI, Mistral OCR) | Vừa | Trả phí | Tốt | Gửi tài liệu lớp ra ngoài: trái ràng buộc |

### 2. Giọng đọc

| Phương án | Rõ, chuẩn | Bản quyền | Cài đặt | Offline | Giọng TOEIC |
| --- | --- | --- | --- | --- | --- |
| Giọng trình duyệt như hiện nay | Rõ, hơi máy | Có | Không | Tuỳ giọng | Mỹ (máy); Google, Edge trực tuyến |
| **Commons + giọng Windows + quy đổi tốc độ (chọn)** | Người thật cho từ; máy cho câu | Có, ghi công | Không; thêm giọng vùng: 5 cú nhấp | Có | Mỹ, Anh; Úc, Canada qua giọng Windows |
| Từ điển (MW, Oxford, Cambridge), Forvo | Tốt | Không (cấm lưu hoặc cấm truy vấn tự động) | Khoá | — | — |
| TTS đám mây | Rất tốt | Có | Tài khoản, khoá | Sau khi tạo | Đủ 4; nhưng gửi câu của tài liệu ra ngoài |
| Kokoro-82M (tuỳ chọn) | Tự nhiên | Apache-2.0 | Khoảng 0,4 GB | Có | Mỹ, Anh |

### 3. Dữ liệu học

| Phương án | Trần dữ liệu | Chi phí mỗi lần lưu | Cài đặt | Agent đọc được | Mở bằng nhấp đúp |
| --- | --- | --- | --- | --- | --- |
| `localStorage` cả khối (hiện nay) | 5 MB: vỡ ở khoảng buổi 76 | Tăng theo số buổi; > 50 ms từ N ≤ 50 | Không | Không | Có |
| IndexedDB theo bản ghi | Lớn | Nhỏ | Không | Không | Có |
| SQLite WASM + OPFS | Lớn | Nhỏ | Không | Không | Không (cần http) |
| **Node + `node:sqlite`, máy chủ 127.0.0.1 (chọn)** | Lớn | 0,1–0,9 ms giao diện, không tăng theo N | Node.js, nhấp đúp `Nhip.cmd` | Có (`learnerInsights`, chỉ đọc) | Có, qua `Nhip.cmd` |

Chọn Node + SQLite vì người học đã quyết, và vì đây là phương án duy nhất để trợ lý AI đọc được dữ liệu học (lỗi sai, tỉ lệ nhớ) mà không cần người học tự xuất tệp. Đổi lại: cần cài Node và giữ cửa sổ `Nhip.cmd` mở trong lúc học.

### 4. Kết nối AI

| Phương án | Đơn giản | Nhiều client | An toàn | Tự động |
| --- | --- | --- | --- | --- |
| Chỉ tệp hướng dẫn và skill (hiện nay) | Cao | Claude Code tốt; Codex, Cursor theo AGENTS.md | Nhờ hook | Không |
| **MCP stdio mỏng + trang Tải lên + một cú nhấp (chọn)** | Cao | Cả 5 client | Luật nằm trong mã | Tác vụ trên máy của Claude Desktop |
| Máy chủ cục bộ + SQLite + MCP (giai đoạn sau) | Thấp | Cả 5 | Cần kiểm Host, Origin, token | Có |
| Claude API trong ứng dụng | Vừa | Không liên quan | Khoá API trong máy chủ | Có; khoảng 0,23 USD/buổi |
| Đính kèm tệp trong chat | Cao | Tuỳ client | Mất tệp gốc, mất dấu đáp án, AI gõ lại | Không |

### 5. Ôn từ

| Phương án | Dự đoán (log loss) | Công sức | Ghi chú |
| --- | --- | --- | --- |
| SM-2 (hiện nay) | 0,722 | 0 | Không có xác suất nhớ |
| **FSRS-6 mặc định (chọn), tối ưu sau** | 0,366 → 0,346 | 1–2 ngày (bản thử có sẵn) | Mở, có vectơ kiểm thử |
| FSRS-7 | 0,340 | Chưa có trong Anki | Chờ |
| HLR, mô hình nơ-ron | 0,469 / 0,333 | Cần dữ liệu nhiều người | Không hợp một người học |

## Trade-off Analysis

- **Bóc tách.** Chép nguyên văn là việc tất định, nên giao cho chương trình: nhanh, 0 token, kiểm thử được. Phán đoán giao cho AI. Nhưng AI mạnh vẫn "sửa hộ" trên ảnh mờ, nên phải có kiểm tra bằng chương trình chứ không dựa vào lời dặn. Cái giá: khoảng 600 dòng mã mới cộng một bộ đề vàng phải bảo trì. Điểm mù còn lại: chữ Việt và phiên âm trên ảnh (OCR Windows không đọc được); bù bằng lần đọc thứ hai và người duyệt.
- **Giọng đọc.** Không nguồn nào đạt đủ 7 tiêu chí. Ghép bản ghi người thật (từ) với giọng máy trên máy (câu) thì đạt, đổi lại chất lượng không đồng đều và hầu như không có giọng Úc, Canada bằng người thật.
- **Kết nối AI.**
  - Đưa luật vào mã (MCP) thay vì chỉ vào lời hướng dẫn làm mọi client đi cùng một đường, nhưng thêm một thành phần phải duy trì theo đặc tả MCP đang đổi (2026-07-28).
  - Không có trigger tự động trên gói thuê bao: chấp nhận một cú nhấp để khỏi phải có khoá API và máy chủ.
- **Ôn từ.** FSRS thắng rõ về dự đoán nhưng lợi ích khối lượng ôn ở tham số mặc định chỉ khoảng 10%. Giá trị chính là xác suất nhớ từng thẻ và mục tiêu nhớ chỉnh được. Bằng chứng do nhóm tác giả FSRS tạo, chưa có thử nghiệm ngẫu nhiên có đối chứng.
- **Hình ảnh.** Hiệu ứng nhỏ, có rủi ro tự tin quá mức. Chỉ dùng có chọn lọc, ở mặt sau.

## Consequences

- **Dễ hơn:**
  - dữ liệu bài học chính xác và kiểm chứng được;
  - AI nào cũng đi cùng một đường có kiểm tra;
  - tốc độ đọc có tác dụng thật;
  - âm thanh offline, hợp lệ;
  - lịch ôn hiểu xác suất nhớ;
  - giáo viên chia sẻ được bài mà không cần máy chủ.
- **Khó hơn:**
  - thêm bộ đọc XLSX, PPTX, PDF và lệnh `verify`, `audio`;
  - Office COM mong manh;
  - thêm MCP server và cấu hình cho nhiều client;
  - File System Access chỉ có trên Chrome, Edge và thường phải cấp quyền mỗi phiên;
  - phải chuyển dữ liệu thẻ sang FSRS.
- **Cần xem lại:**
  - ADR-001: bỏ lý do loại MCP;
  - ranh giới "không thêm dịch vụ" trong `AGENTS.md`;
  - đặc tả MCP 2026-07-28 (bỏ `initialize`);
  - lỗi 403 có chặn tác vụ Claude Desktop không;
  - FSRS-7 khi vào Anki;
  - giá model và vòng đời model;
  - tài liệu thật (thay cho tài liệu tự soạn) sau khi tìm hiểu người dùng.

## Action Items

1. [x] **Giai đoạn 0** (giọng mặc định: giọng Microsoft trên máy; bản ghi Commons chỉ dùng khi bật trong Cài đặt):
   - `TA.ui.speak`: ưu tiên giọng trên máy, chờ `voiceschanged`, quy đổi tốc độ theo nấc;
   - thêm nút "Nghe chậm" và cài đặt giọng theo vùng;
   - bỏ ưu tiên Aria, Jenny (giọng trực tuyến);
   - viết test cho bảng quy đổi.
2. [ ] **Tìm hiểu người dùng 3 tuần:** kiểm kê tài liệu thật, nghe mù, phỏng vấn giáo viên, nhật ký, thử luồng, thí nghiệm ảnh; cập nhật ADR này.
3. [x] **Giai đoạn 1 (bóc tách)** (eval mới mới có S9; S10–S12 còn lại):
   - đưa `xlsx.mjs`, `pptx.mjs`, `pdf-table.mjs`, `pdf.mjs` vào `tools/lib/`;
   - `read` cho PDF, XLSX, PPTX; `convert` (Office COM); `render` (Windows.Data.Pdf và OCR);
   - `verify` (đối chiếu nguồn, cấu trúc, khoá, hai lần đọc);
   - bộ đề vàng; eval S9–S12;
   - cập nhật `docs/agent/them-bai-hoc.md`.
4. [x] **Giai đoạn 2 (dữ liệu):**
   - `tools/lib/db.mjs`, `tools/server.mjs`, `Nhip.cmd`; `js/core/remote.js` (bộ theo dõi Proxy, SSE, bộ chuyển tệp);
   - `TA.store.track`, `adopt`, `setTracker`; content-sync và settlePast đi qua `track`;
   - test `tools/tests/server.test.mjs` và E2E trên Chrome (ôn thẻ, ghi chú, tải lại, đính kèm);
   - còn lại: chạy content-sync ở máy chủ, chỉ lưu phần người học sở hữu, vẽ Sổ lỗi sai theo trang (các trang này vẫn O(n)).
5. [x] **Giai đoạn 3 (luồng AI)**: đã làm `tools/mcp-server.mjs` (9 công cụ gồm `nhip_learner_insights` đọc SQLite chỉ đọc, 3 prompt, 3 tài nguyên; test `tools/tests/mcp.test.mjs`), `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, trang "Gửi tài liệu" (`POST`/`GET /api/inbox`, ghi chú `_meta.json`), tự nạp nội dung (SSE), mục "chỗ trợ lý chưa chắc" ở trang chủ. Chưa làm: gói `.mcpb`, `setup-ai`, skill `.agents/skills/`, nút deep link. Kế hoạch ban đầu:
   - `tools/mcp-server.mjs` và test;
   - cấu hình dự án, skill `.agents/skills/`, `.mcpb`, `setup-ai`;
   - ứng dụng: trang Tải lên, tự nạp, Chờ duyệt, Xuất cho trợ lý; mẫu 7 phần trong schema và `check`;
   - sửa ADR-001, `AGENTS.md`.
6. [x] **Giai đoạn 4 (ôn từ)** (lệnh `audio`, `image` đã có, chưa chạy thật trên mạng; mỗi lần chạy hỏi người học):
   - `js/domain/fsrs.js` kèm 34 kiểm tra;
   - 2 nút; tách thẻ Việt → Anh; thẻ nghe, điền, dạng từ;
   - lệnh `audio`; ảnh (trường, lệnh, trang ghi công);
   - test không có dữ liệu cá nhân trong header.
7. [ ] **Giai đoạn 5 (tuỳ chọn):** gói `.nhip`; tác vụ Claude Desktop; Kokoro; tesseract.js; Claude API.
8. [ ] **Sau mỗi giai đoạn:** `npm run check`, và cho agent mới làm lại eval S1, S4 cùng các kịch bản mới.
