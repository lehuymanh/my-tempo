# ADR-006: Gộp TOEIC Grader vào Nhịp thành phần Nói & Viết, có bộ máy Python chạy ngầm

**Status:** Accepted (2026-12-05). Người học yêu cầu: "gộp vào chương trình này nhé, tái cấu trúc toàn bộ chương
trình cũ này, xây dựng bao quanh harness và architect mới nhưng giao diện theo hơi hướng này, tôi chỉ cần tinh
chỉnh lại sao cho mượt mà, chuyển động hiệu ứng đẹp, sinh động như game ý", rồi duyệt kế hoạch: "Duyệt theo đề xuất".
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-001 (script cổ điển, không ES modules), ADR-003 (máy chủ SQLite, MCP, không API trả phí trong
app), ADR-004 (gói cài), ADR-005 (phòng thi không hoạt ảnh). Dữ kiện: `docs/nghien-cuu-gop-toeic-grader.md`;
các bước: `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`.

## Context

- Nhịp lo sổ học và Listening & Reading; TOEIC Grader (repo `lehuymanh/TOEIC_GRADER`, bản 0.7.1) lo Speaking &
  Writing: màn thi đúng thời gian ETS, ghi âm, pipeline bằng chứng (faster-whisper, pyin, webrtcvad, mô hình âm vị
  ONNX đã hiệu chỉnh), chấm qua MCP, Claude Code, Claude API. Hai bên gần như không trùng tính năng
  (nghiên cứu §0.1).
- Pipeline của Grader chỉ có ở Python; Nhịp là Node, 0 dependency (`AGENTS.md:17`). Viết lại bằng Node mất hiệu
  chỉnh đã nghiệm thu và phải thêm gói npm có mã gốc (nghiên cứu §5.3).
- Luật Nhịp va với Grader: cấm ES modules (`AGENTS.md:87`), cấm tải YouTube (`AGENTS.md:86`), không nới kiểm
  Host/Origin/cookie (`AGENTS.md:77`); FFmpeg (GPL) trong bộ cài Grader chỉ được duyệt cho phạm vi "bạn và người
  quen" (`E:\TOEIC_GRADER\LICENSES.md:151-153`).

## Decision

1. **Nhịp là chương trình chính.** Harness (AGENTS.md bản đồ, `docs/agent/`, công cụ, hook, eval, CI), kiến trúc
   tầng `core ← domain ← features ← app.js` và giao diện của Nhịp áp cho cả chương trình (Q1).
2. **TOEIC Grader thành "bộ máy Nói & Viết"** (`engine/`, Python): bỏ giao diện web, giữ pipeline, thời gian ETS,
   chấm và MCP `toeic-speaking`. Tiến trình do `tools/server.mjs` khởi động, theo dõi, tắt; nghe một cổng ngẫu nhiên
   trên 127.0.0.1 và chỉ nhận yêu cầu có khoá bí mật sinh mỗi lần chạy.
3. **Trình duyệt chỉ nói chuyện với máy chủ Nhịp.** `/api/sw/*` được chuyển tiếp máy chủ-tới-máy chủ; kiểm
   Host/Origin/cookie/`X-Nhip` của Nhịp giữ nguyên.
4. **Ngoại lệ dependency chỉ cho `engine/`:** một runtime Python kèm gói và các thư viện đã liệt kê trong
   `LICENSES` của Grader. Phần Nhịp vẫn 0 dependency, script cổ điển; màn Nói & Viết viết lại bằng script cổ điển
   dưới `TA.sw.*`. Tệp AudioWorklet của bộ ghi âm là tệp riêng nạp bằng `audioWorklet.addModule`, không đổi kiểu mã
   của ứng dụng.
5. **Giao diện theo Nhịp**, bỏ kế hoạch Duolingo D1–D6 của Grader (Q2). Thêm hệ chuyển động một nơi
   (`css/tokens.css`, `js/core/motion.js`) bằng CSS, Web Animations API và View Transitions, không thêm thư viện;
   có cài đặt "Hiệu ứng: đầy đủ / nhẹ / tắt" và tôn trọng `prefers-reduced-motion` (Q3). Không XP, huy hiệu, bảng
   xếp hạng; chuỗi ngày giữ như hiện có.
   *Đổi ngày 2026-12-25:* chuỗi ngày và số ngày có học tính cả ngày làm bài Nói & Viết (phiên có ít nhất một câu đã làm);
   điểm 0–200 chỉ lấy từ đề đủ câu, bài luyện vài câu không đè lên.
6. **Màn thi L&R và S&W không hoạt ảnh**, như máy thi thật (Q4, ADR-005).
7. **Nói & Viết chỉ chạy khi mở bằng `Nhip.cmd`** (ghi âm cần máy chủ); đường `file://` không có phần này (Q5).
8. **Bỏ tải video YouTube** (yt-dlp, deno); vẫn nhận tệp video người học tự đưa vào (Q6).
   *Đổi ngày 2026-12-08 (P6.1, `docs/luu-tru/ke-hoach-p6-speaking.md`, người học duyệt):* trang Thêm đề Speaking tải video
   YouTube khi người học tự dán link (yt-dlp, deno; mỗi lần một video, không playlist, kênh; không đọc cookie trình
   duyệt). Agent vẫn không tự tải; chép chính tả vẫn chỉ nhúng.
9. **Chấm:** cách chính là Claude Code tự động (`claude -p` với các cờ đã chốt ở Grader 0.7.1), rồi dán lời nhắn;
   Claude API trả phí giữ trong Cài đặt, mặc định ẩn (Q7).
10. **Repo chung là `lehuymanh/TOEIC_GRADER` (private)**, tái cấu trúc: mã Nhịp ở gốc, Grader vào `engine/`, giữ
    lịch sử git của Grader (Q8).
11. **Một bộ cài Inno Setup** (Node, Nhịp, Python, mô hình; khoảng 900 MB), phát hành trong phạm vi "bạn và người
    quen" như quyết định A1 về FFmpeg; dữ liệu cả hai phần ở `%LOCALAPPDATA%\Nhip\du-lieu`, ngoài thư mục cài; bản
    cài đầu tiên chép dữ liệu cũ từ `%LOCALAPPDATA%\toeic-grader` và giữ nguyên bản cũ (Q9). Điều này thay quyết
    định "zip + Node, dữ liệu trong thư mục cài" của ADR-004 cho bản gộp.
12. **Kiểm thử giao diện ở PC/laptop (1366, 1920 px) và chế độ tối**; bỏ kiểm 375 px (Q10).
13. **Tên "Nhịp TOEIC", phiên bản 2.0.0**; TOEIC Grader dừng ở 0.7.1 (Q11).
14. Trong giao diện, một lần làm bài Nói/Viết gọi là **bài làm** (tránh trùng "buổi học" = `session` của Nhịp).

## Options Considered

| Phương án | Kết quả |
| --- | --- |
| 1. Nhịp là vỏ, Grader chạy như bộ máy ngầm (biến thể chuyển tiếp qua máy chủ Nhịp) | **Chọn** |
| 2. Đưa giao diện và harness của Nhịp vào FastAPI | Không chọn: viết lại ~21 nghìn dòng công cụ Node và API đồng bộ; mất harness L3, L5 |
| 3. Viết lại Grader bằng Node | Không chọn: không có bản Node của pyin, webrtcvad; mất hiệu chỉnh; phá luật 0 dependency |
| 4. Hai app ghép lỏng, chung thiết kế | Không chọn: không thành một chương trình |

Chi tiết và nguồn: nghiên cứu §5.

## Trade-off Analysis

- **Được:** một chương trình, một điều hướng; giữ nguyên pipeline và bộ test Python đã nghiệm thu; luật bảo mật của
  Nhịp không phải nới; harness Nhịp bao cả phần mới.
- **Mất:** hai runtime trong một gói, gói to (khoảng 900 MB so với ~38 MB của Nhịp); vòng đời tiến trình phải lo;
  phần Nói & Viết không chạy ở `file://`; mất tính năng tải YouTube.

## Consequences

- `AGENTS.md` có thêm mục `engine/` và luật riêng của nó (thời gian ETS là nguồn sự thật chung; âm thanh không rời
  máy; không LLM cục bộ; không GPL/LGPL/NC khi chưa duyệt). Sửa `AGENTS.md` thì chạy lại eval (`AGENTS.md:109`).
- `npm run check` gọi thêm test của `engine/`; CI dựng thêm Python.
- Bản gộp không lên GitHub Releases công khai cho tới khi người học quyết lại phạm vi FFmpeg và chọn giấy phép
  cho mã Grader.

## Action Items

Theo các phase G1–G9 của `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`, mỗi phase dừng chờ duyệt.
