# Bản thử ngày 25/09/2026

Các bản thử dưới đây kiểm chứng tính khả thi cho `docs/ADR-003-nhip-v2.md` và `docs/thiet-ke-v2.html`.

- **Không** được nạp vào ứng dụng, **không** nằm trong `npm run check`.
- Khi triển khai, chúng được viết lại vào `tools/lib/` và `js/domain/`, kèm test thật.
- Tất cả 0 thư viện, chạy bằng Node 24.
- Chỉ đọc dự án; tệp sinh ra thì ghi vào `.tmp/`.

## fsrs/: thuật toán ôn từ FSRS-6

| Tệp | Là gì |
| --- | --- |
| `fsrs.js` | FSRS-6 dạng script cổ điển (IIFE, tự gọi `TA.srs.register('fsrs', …)`), 220 dòng. Có sẵn: tham số mặc định, xác suất nhớ R, khoảng ôn theo mục tiêu nhớ, công thức ôn trong ngày, chuyển thẻ SM-2 (cầu nối của fsrs-rs), phát lại `reviewLog`, xáo khoảng ôn tất định. |
| `harness.mjs` | 34 kiểm tra: 28 bộ số chính thức của ts-fsrs, py-fsrs, fsrs-rs; 5 kiểm tra tính chất; 1 kiểm tra tích hợp nạp `js/core/utils.js` và `js/domain/srs.js` thật. |

```bash
node docs/thu-nghiem/2026-09-25/fsrs/harness.mjs
```

Kết quả ngày 25/09/2026: **34/34 đạt**, sai khác lớn nhất 4·10⁻⁵. Thêm `--luu` để ghi `harness-results.json` bên cạnh.

## boc-tach/: bóc tách tài liệu và kiểm chứng

| Tệp | Là gì |
| --- | --- |
| `xlsx.mjs`, `pptx.mjs` | Đọc Excel và PowerPoint thành Markdown, dùng `tools/lib/zip.mjs` và `parseXml` của `docx.mjs`. Đạt 15/15 ca khó: ô gộp, ngày, sheet ẩn, thứ tự slide, bảng, ghi chú. |
| `pdf-table.mjs` | Dựng bảng từ `pdftotext -table`: cột theo khoảng trắng, dòng nối, bảng vắt trang. Đạt 50/50 ô. |
| `extract.mjs` | Định dạng trích xuất chung `nhip-extraction/0.1` cho PDF, OCR, DOCX, XLSX, PPTX, kèm cờ: không có lớp chữ, TCVN3, chỗ trống bị ngắt, gạch nối cuối dòng, sheet ẩn… Cách dùng: `node extract.mjs pdf <tệp.pdf>` (tương tự `ocr`, `docx`, `xlsx`, `pptx`). |
| `provenance.mjs` | Đối chiếu nguồn và kiểm cấu trúc cho `session.json`. Cách dùng: `node provenance.mjs <session.json> <extraction.json hoặc .txt>`. Kết quả thử: 0 báo nhầm, bắt 11/11 lỗi cài vào. |
| `reconcile.mjs` | Đối chiếu hai lần đọc cho ảnh: OCR Windows (JSON có toạ độ) so với bản AI chép. Kết quả thử: 0 báo nhầm mức cao hoặc vừa trên scan sạch, bắt 12/14 lỗi cài vào. |
| `winrt.ps1` | PowerShell 5.1, không cần cài gì: cắt trang PDF thành PNG (Windows.Data.Pdf) và OCR tiếng Anh (Windows.Media.Ocr). Đặt `$Mode = 'render'` hoặc `'ocr'`; thư mục làm việc (chứa `img\`, `out\`) là thư mục hiện tại hoặc `$Base`. |
| `data.mjs`, `make-docs.mjs`, `make-trap.mjs`, `metrics.mjs` | Bộ sinh đề TOEIC 4 trang tự soạn (không phải đề ETS) cùng đáp án chuẩn, trang bẫy có 8 lỗi cố ý của "cô", và các phép đo CER/WER cùng cấu trúc. Đây là nền cho bộ đề vàng ở giai đoạn 1. |

```bash
node docs/thu-nghiem/2026-09-25/boc-tach/make-docs.mjs
```

Lệnh trên sinh HTML và đáp án chuẩn vào `.tmp/de-vang/`. In ra PDF bằng Chrome (`--headless=new --print-to-pdf`). Chụp ảnh bằng `--screenshot`.

## mcp/: MCP server "nhip" (chỉ đọc)

| Tệp | Là gì |
| --- | --- |
| `nhip-mcp-spike.mjs` | Máy chủ MCP qua stdio, 0 thư viện. Có 3 công cụ (`nhip_status`, `nhip_list_sessions`, `nhip_get_session`), 1 quy trình dựng sẵn (`them_bai_hoc`), 3 tài nguyên, và kênh báo tệp mới (tuỳ chọn, `NHIP_WATCH_INBOX`). Đầu ra chỉ có ASCII, để không hỏng tiếng Việt trên Windows. |
| `test-client.mjs` | Client kiểm tra: initialize → tools/list → prompts → tools/call → resources. |
| `proposed-surface.json` | Bản đầy đủ 8 công cụ, 3 quy trình, tài nguyên đề xuất cho giai đoạn 3. |

```bash
node docs/thu-nghiem/2026-09-25/mcp/test-client.mjs
```

Kết quả ngày 25/09/2026: **29/29 kiểm tra đạt**. Bản thử **chưa** được đăng ký vào Claude Code, Claude Desktop, Codex hay Cursor. Việc đăng ký thuộc giai đoạn 3 và cần người học đồng ý.
