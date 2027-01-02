# Kế hoạch Nhịp (v8)

Đây là kế hoạch hiện hành duy nhất của Nhịp. Các kế hoạch cũ (v3 đến v7, P5, P6, kế hoạch của TOEIC Grader trước khi gộp, các prompt bàn giao) nằm ở `docs/luu-tru/` và `engine/docs/luu-tru/`, chỉ để tra lịch sử, không làm theo.

- **Ngày lập:** 2026-12-16, sau bản phát hành `2.4.0` (2026-12-13).
- **Bản mới nhất:** `2.15.1` (02/01/2027, tag `v2.15.1`, mục `2.15.1` của `CHANGELOG.md`).
- **Vì sao có kế hoạch mới:** các bản `2.3.0` đến `2.4.0` có nhiều việc nằm ngoài kế hoạch v7 (trình cài một tệp, sách Oxford, gói đề zip, "Gặp lại trong đề", luyện theo Part), bảng phiên bản trong kế hoạch v7 không còn đúng, và repo có hơn 20 tệp kế hoạch cũ nên không ai biết tệp nào đang dùng.
- **Cách giữ tệp này đúng:** việc mới chưa có trong kế hoạch thì thêm một dòng vào bảng Trạng thái trước khi làm; PR gộp xong thì sửa cột Trạng thái; phát hành xong thì thêm một dòng vào bảng Phiên bản. Không mở tệp kế hoạch thứ hai.

## Trạng thái

| Chặng | Nội dung | PR | Trạng thái |
| --- | --- | --- | --- |
| v8-0 | Sửa lỗi đang hỏng | #51 | Xong, đã gộp |
| v8-1 lô A, C | Giọng đọc nhanh: nạp sẵn, cache, phát theo câu | #52 | Xong, đã gộp |
| v8-1 nạp nhanh | Lưu bản fp16 đã tối ưu (định dạng ORT) trên máy người học | #61 | Xong, đã gộp; chưa chạy với mô hình thật trên máy người học |
| v8-1 lô B | So mô hình, giảm beam, chạy song song | | Đã đo trên máy người học (01/01/2027): giao diện chọn sẵn Kokoro `q8f16`, giữ `beam_size = 5`, thêm chọn và tải mô hình Whisper; đã gộp cục bộ vào `main`. Còn chờ CPU rảnh (< 20%): đo độ trễ `q8f16` và `pyin` chạy song song |
| v8-2 | Trang Đề & sách, luyện đề | #54 | Xong, đã gộp |
| v8-3 lô 0 | Oxford trỏ ảnh: phần mã | #55 | Xong, đã gộp |
| v8-3 lô 1 | Oxford trỏ ảnh: chạy với dữ liệu thật | | Chưa bắt đầu, chạy trên máy người học |
| v8-4 | Cài đặt chắc chắn | #56 | Xong, đã gộp |
| v8-4 sửa lỗi | Cài dở, ổ đầy, cổng bận, `node.cmd` (CAI-1, 2, 4, 5) | #60 | Xong, đã gộp |
| v8-4 CI | Ma trận CI cho test cài đặt trên Windows, macOS | #53 | Xong, đã gộp |
| v8-4 sửa lỗi | Gỡ thư mục cài dở của bản cũ (phần còn lại của CAI-1) | #63 | Xong, đã gộp |
| v8-5 | Điều hướng | #57 | Xong, đã gộp |
| Tài liệu | Một kế hoạch, dọn kế hoạch cũ vào `luu-tru/` | #58 | Xong, đã gộp |
| Lộ trình toàn diện, chặng 1 | Vá 19 lỗi (bảo mật, mất nháp và sao lưu, đua luồng, Windows/CI), tách `web/api.py` thành `web/routes/` | | Xong trên `main`, gộp cùng 2.7.2 |
| Lộ trình toàn diện, chặng 2 | Phát âm US/UK trực tiếp, tập phát âm từ offline, đọc đúng số thứ tự và chữ viết tắt | | Xong trên `main`, gộp cùng 2.7.2; nút "Nghe chậm" theo 2.7.2 (mặc định 0,8×) |
| Lộ trình toàn diện, chặng 3–5 | Luyện đề & Listening; Nói & Viết; khép kín bốn kỹ năng (chi tiết: `docs/ke-hoach-v8-hoan-thien-toan-dien.md` mục 4) | | Đã đối chiếu với 2.9.0; phần chưa có đã làm xong trong `2.10.0` (gồm luyện nối tiếp nhiều đề C4-17 và máy chép lời thoại đề nghe C3-12), đã gộp (#78). Máy chép lời thoại mới thử với giọng tổng hợp trên Linux, chưa thử băng đề thật, Windows, macOS. Không làm: C4-12 đến C4-16 (thang 0–200 mới, bộ mẫu vàng, phát âm), vẫn hoãn theo mục "Thu nhỏ hoặc hoãn từ v7" |
| Trợ lý AI: một đường ghi | Claude Code trong dự án ghi bằng lệnh, MCP `nhip` chỉ đọc (`--chi-doc`); sửa lệnh eval | #69 | Xong, đã gộp; eval S1, S4, S13 đạt |
| Trợ lý AI: nút "Nhờ AI soạn bài" | Trang Gửi tài liệu gọi Claude Code trên máy người học (`tools/lib/ai-compose.mjs`, `js/features/upload-ai.js`). Đọc được cả ảnh và PDF scan; đã thử trên Windows thật, chưa thử trên macOS thật | #69 | Xong, đã gộp |
| Trợ lý AI: "Nhờ AI tìm đề" | Ưu tiên nguồn chính thức; gợi ý cả đề sưu tầm chưa rõ nguồn, có nhãn "chưa rõ nguồn"; không dẫn tới bản chép sách đang bán; Nhịp không phát hành kèm đề nào (`tools/lib/ai-find.mjs`, `js/features/upload-find.js`); đã thử trên Windows thật, chưa thử trên macOS thật | #69 | Xong, đã gộp |
| Phiên học đầu cho người mới | `#/bat-dau`: 3 câu hỏi, 8 câu Part 5 tự soạn có sẵn, 5 từ, bước tiếp theo (`js/domain/first-session.js`, `js/features/first-session.js`) | #70 | Xong, đã gộp |
| Điểm "ước tính", số phiên bản | Ghi "ước tính" cạnh mọi điểm thi thử; hiện phiên bản ở chân trang, Cài đặt | | Xong, đi cùng `2.8.0` |
| Trình cài nhận ra Nhịp đang chạy trên máy chậm | `stopRunning` đợi cổng đã ghi tới 20 giây, không tắt cứng khi Nhịp im lặng (`tools/install.mjs`) | #76 | Xong, đã gộp |
| Không mở hai bản Nhịp trên cùng dữ liệu | Trình mở đợi bản đang đứng tới 20 giây rồi báo (`tools/launch.mjs` `probeSaved`) | #76 | Xong, đã gộp |
| Trợ lý AI: lời giải khi đáp án đến sau | Công cụ MCP `nhip_set_explain`, `nhip_get_session` báo câu thiếu lời giải, eval S17 (trượt 3 trên 3 trước khi sửa, đạt sau khi sửa) | #78 | Xong, đã gộp |
| Trợ lý AI bớt sai | Hook tự so đáp án `tai-lieu` với khoá trong tệp gốc; eval S7 kiểm việc hỏi lại, tách "bị chặn quyền" với "làm sai", thêm S16 (đường MCP); chỉ thêm nội dung thì chạy `build` và `verify` | #77 | Xong, đã gộp |
| Tên dễ hiểu hơn | Thay "ROI", "FSRS", "Cornell", "Studio" trên màn hình, hướng dẫn, README | #74 | Xong, đã gộp |
| Gói tải về gọn hơn | Bỏ bài kiểm thử, eval, tài liệu nội bộ khỏi gói (`tools/package.mjs`) | #73 | Xong, đã gộp |
| Gỡ bộ 400 từ | Bỏ danh sách từ chọn theo sách 4800 khỏi mã phát hành | #69 | Xong, đã gộp |
| Sửa mindmap trên sơ đồ | Bấm, bấm đúp, kéo thả, bàn phím, hoàn tác trong cửa sổ Sửa sơ đồ (`docs/superpowers/specs/2026-12-24-sua-mindmap-tren-so-do-design.md`) | #72 | Xong, đã gộp; Flowchart, Timeline chưa làm |
| Kiểm thử người học mới | Bấm mọi nút, 43 kịch bản theo 6 vai cho Ghi chép, Chép chính tả & shadowing, Luyện đề & Nói Viết; chỉ tìm lỗi, chưa sửa (`docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md`) | #72 | Xong phần tìm lỗi (24/12): 3 P0, 3 P1, 20 P2, 17 P3; đã sửa 6 lỗi P0, P1 (M1–M6), 20 lỗi P2 (M7–M26) và 17 lỗi P3 (M27–M43): xong cả 43 lỗi |
| Góp ý giao diện từ đợt thử người học mới | Mục 3 của báo cáo: màn đầu, Ghi chép, Chép chính tả, Đề & sách, Nói & Viết | #78 | Xong, đã gộp. Chưa làm: tách bước đầu trang tạo bài chép thành hai lối (tệp hoặc link, buổi học) |
| Phòng thi giống máy thi thật; Từ điển Hình ảnh bỏ mũi tên thừa | Listening chia đôi, thanh dưới Review, Back, Next; sách 4800 chỉ sáng vật, Oxford chỉ vẽ đường ngắn và sạch | #78 | Xong, đã gộp |
| CI theo sau | Bốn việc ở mục CI bên dưới | #78 | Xong, đã gộp; đường phát hành mới chưa chạy thật trên GitHub |
| Màu màn Luyện | Phòng luyện đề giữ bố cục phòng thi nhưng lấy màu của Nhịp; Thi thật giữ nền trắng, thanh xanh đậm; tô lại màu câu đúng, sai ở Đáp án và Xem lại | #80 | Xong, trong `2.11.0` |
| Linh vật đi dạo | Tám con vật đi dạo trong Nhịp, kéo thả được, tắt trong Cài đặt hoặc chuột phải; nấp khi thi, ghi âm, in (`docs/ADR-008-linh-vat.md`) | #80 | Xong, trong `2.11.0`; chưa thử trên màn cảm ứng thật |
| Chuẩn tạo linh vật | Agent, model bất kỳ tạo được linh vật mới từ một bản mô tả ngắn, có cổng kiểm tự động (`docs/agent/tao-linh-vat.md`) | #80 | Xong, trong `2.11.0` |
| Nút Thoát Nhịp | Lưu nốt phần đang gõ ở mọi cửa sổ, sao lưu rồi mới tắt; sao lưu hỏng thì không tắt | #80 | Xong, trong `2.11.0` |
| Báo thức học | Tới giờ Windows cho linh vật hiện ở góc phải dưới màn hình kèm bóng lời và nhạc, kể cả khi Nhịp đang đóng; bản đầu chỉ có trên Windows (`docs/ADR-009-bao-thuc.md`) | #80 | Xong, trong `2.11.0`; đã reo thật trên ba máy Windows của GitHub (`tools/bao-thuc-e2e.mjs`), chưa nghe nhạc trên máy có loa |
| Kiểm thử sâu 29/12 | Từng tính năng và 7 vai người học, tập trung học từ mới, luyện nói, luyện viết; hộp xác nhận xoá, phiên bản và tiến độ khi nhập gói; chia đoạn video thi (`docs/thu-nghiem/2026-12-29-qa/ket-qua-sua.md`) | #83 | Xong mọi lỗi P0, P1; đã gộp 29/12. Chưa thử chia đoạn với video thật của năm kênh |
| Học từ mới chủ động hơn | Nghiên cứu cách học và ứng dụng khác (`docs/nghien-cuu-hoc-tu-chu-dong.md`); thiết kế và demo (`docs/thiet-ke-hoc-tu-moi.md`, `.html`) | #84 | Bản nháp, đã thay bằng đặc tả Hướng B ở dòng dưới |
| Nâng cấp toàn diện học từ vựng (Hướng B) | Đặc tả 4 pha từ `main` (`b157420`) và demo Trước/Sau (`docs/dac-ta-nang-cap-hoc-tu-vung.md`, `docs/demo-nang-cap-hoc-tu-vung.html`) | | Đã hoàn tất và gộp cục bộ cả 4 pha vào `main` sau kiểm cổng độc lập (Opus 5.6 `0 P0 · 0 P1`): Pha 1 (`6aa5142`), Pha 2 (`e5e204e`), Pha 3 (`0999335`), Pha 4 (`75ff2fc`), kèm `docs/ADR-010-hoc-tu-nang-cap.md` |
| Xây lại Từ điển và Thêm từ vựng | Lấy nhanh 1 chạm từ nguồn mở, Merriam-Webster chỉ xem trong RAM, dán câu báo + GOV.UK (OGL v3.0), vá 8 lỗi bộ đọc từ điển (`docs/dac-ta-tu-dien-va-them-tu.md`, `docs/demo-tu-dien-va-them-tu.html`) | | Đã gộp cục bộ vào `main` (`ee82119`); 6 lỗi P2 của cổng Chặng 2 đã vá và gộp cùng Pha 2 (`e5e204e`) |
| Kế hoạch kiểm thử toàn diện đa persona | 8 persona (V1–V8), 239 ca kiểm thử, hạ tầng 4 tầng và điều phối 3 sóng subagent Claude (`docs/ke-hoach-kiem-thu-hoc-tu-vung.md`) | | Người học đã duyệt, sẵn sàng dùng khi triển khai mã |
| Rà soát giao diện và chuyển động 30/12 | 30 trang, lớp nổi, phông, chuyển động ở năm khung màn hình (`docs/thu-nghiem/2026-12-30-giao-dien/bao-cao.html`) | #84, #85 | Tìm được 109 mục, 11 nặng. Đã sửa cả 11 mục nặng và 8-10 (đổi thứ tự); còn 97 mục, chờ người học chọn đợt |
| Linh vật mộc, mũm mĩm | Bỏ trang phục, đạo cụ của tám con, bơm tròn thân và má (`docs/ADR-008-linh-vat.md`) | #86 | Xong, người học đã duyệt hình |
| Audit & căn chỉnh giao diện (UI/UX) | Hai luồng audit độc lập (73 phát hiện: `1 P0 · 28 P1 · 44 P2`), sửa thẳng hàng, viền, chiều cao điều khiển, sáng/tối và lời thoại; cổng kiểm ảnh Opus 5.6 `PASS (0 P0 · 0 P1)` | | Xong, đã gộp cục bộ vào `main` (`94d206b`), phát hành trong `2.14.0` |
| Từ điển Anh–Việt offline, tra nhanh, Chép chính tả, giờ luyện, linh vật | Từ điển `data/tu-dien-vi.js`, ngăn kéo tra nhanh, `/api/news`, `/api/translate`; lá chắn phụ đề, cụm bài, gộp/tách bài; giờ luyện từng phút; dáng đi linh vật; sửa `Test-Recyclable` của bộ cài | | Đã gộp vào `main`, phát hành trong `2.15.0` |
| Hệ tài liệu Spec-First, `ARCHITECTURE.md`, chuẩn 26 cỡ PC & Eval `pass@k` | `ARCHITECTURE.md`, `docs/README.md`, `docs/SPEC-MAU.md`, `docs/api-may-chu.md`, `docs/van-hanh-va-phat-hanh.md`, `.github/pull_request_template.md`, `tools/tests/spec.test.mjs`, chuẩn 26 màn hình PC, nhóm `ui` nhẹ trong `engine/pyproject.toml`, `grade.mjs summary` (`pass@k`/`pass^k`) | | Xong, gộp vào `main`, phát hành trong `2.15.1` |
| Phát hành | `2.5.0` | #59 | Đã gắn tag `v2.5.0` |
| Phát hành | `2.8.0` | | Đã phát hành (`v2.8.0`) |
| Phát hành | `2.9.0` | #76 | Đã phát hành (`v2.9.0`) |
| Phát hành | `2.10.0` | #79 | Người học duyệt gộp và phát hành ngày 26/12 (`v2.10.0`). Còn phải thử trên máy Windows thật: tự đánh dấu video của năm kênh, chép chính tả với YouTube (kể cả khi mạng đứt) |
| Phát hành | `2.11.0` | #80 | Người học duyệt gộp và phát hành ngày 27/12; chờ gộp vào `main` |
| Phát hành | `2.14.0` | | Phát hành ngày 01/01/2027 (`v2.14.0`) |
| Phát hành | `2.15.0` | | Phát hành ngày 02/01/2027 (`v2.15.0`) |
| Phát hành | `2.15.1` | | Phát hành ngày 02/01/2027 (`v2.15.1`) |

## Phiên bản đã phát hành

Bảng này thay bảng phiên bản trong kế hoạch v7 (bảng đó ghi `2.3.0` là v7-1, v7-5, v7-6; thực tế khác). Nguồn: `CHANGELOG.md` và tag git.

| Bản | Ngày | Nội dung chính | Thuộc |
| --- | --- | --- | --- |
| `2.2.0` | 2026-12-10 | Thử nghiệm 17 chân dung, Từ điển Hình ảnh Stage 01, từ điển học tập, sửa Nói & Viết | v6 |
| `2.2.1` | 2026-12-10 | Rà soát bảo mật, pentest | Ngoài kế hoạch |
| `2.2.2` | 2026-12-10 | Không mất dữ liệu khi đổi tab, nhãn trung thực, chấm đủ quy tắc | v7-0 |
| `2.3.0` | 2026-12-11 | Trình cài một tệp `Nhip-Setup.exe` cho Windows | Ngoài kế hoạch |
| `2.3.1` | 2026-12-11 | Sửa gỡ, cài; CSDL tự nâng cấp; bộ cài macOS; gói sách Từ điển Hình ảnh; bộ từ theo sách | Ngoài kế hoạch |
| `2.3.2` | 2026-12-11 | Mở Nhịp trong cửa sổ riêng | Ngoài kế hoạch |
| `2.3.3` | 2026-12-11 | Trình cài tắt Nhịp đàng hoàng; đường dẫn tên ngắn 8.3 | Ngoài kế hoạch |
| `2.4.0` | 2026-12-13 | Giọng Kokoro-82M offline (v7-3); chuyển động (v7-5); nút khởi động lại bộ máy, mở rộng `ui-smoke.py`, `features-e2e.py` (v7-6); sách Oxford; "Gặp lại trong đề"; gói đề thành zip (PR #47); luyện theo Part (PR #46); sửa lỗi P0 đến P2 | v7 và ngoài kế hoạch |
| `2.5.0` | 2026-12-16 | Sửa lỗi đang hỏng (v8-0); giọng đọc nhanh, nạp Kokoro nhanh hơn (v8-1); Đề & sách, luyện đề (v8-2); Oxford trỏ ảnh lô 0 (v8-3); cài đặt chắc chắn và sửa 4 lỗi bộ cài, CI bộ cài trên nhiều máy (v8-4); điều hướng 5 nhóm (v8-5) | v8 |
| `2.8.0` | 2026-12-24 | Phiên học đầu cho người mới; "Nhờ AI soạn bài", "Nhờ AI tìm đề"; gỡ bộ 400 từ; gộp hai chặng v8 của `main` | v8 |
| `2.9.0` | 2026-12-25 | Sửa 43 lỗi từ đợt thử người học mới; sửa mindmap ngay trên sơ đồ; tên dễ hiểu trên màn hình; gói tải về gọn hơn | v8 |
| `2.10.0` | 2026-12-26 | Phòng thi giống máy thi thật; lưới câu, sửa lời giải, máy chép lời thoại ở Xem lại; luyện nối tiếp nhiều đề Nói & Viết; Từ điển Hình ảnh bỏ mũi tên thừa; hỏi trước khi mất dữ liệu | v8 |
| `2.11.0` | 2026-12-27 | Linh vật đi dạo; báo thức học trên Windows; nút Thoát Nhịp sao lưu trước khi tắt; màu màn Luyện | v8 |
| `2.14.0` | 2027-01-01 | Nâng cấp học từ vựng (Hướng B, 4 pha) & xây lại Từ điển (+50 từ TOEIC `v7-4`); Whisper `large-v3-turbo` & Kokoro `q8f16`; audit & căn chỉnh giao diện toàn ứng dụng | v8 |
| `2.15.0` | 2027-01-02 | Từ điển Anh–Việt offline, ngăn kéo tra nhanh và câu báo thật; lá chắn phụ đề, cụm bài, gộp/tách bài chép chính tả; giờ luyện từng phút theo Part; dáng đi linh vật; sửa an toàn dữ liệu của bộ cài Windows | v8 |
| `2.15.1` | 2027-01-02 | Hệ tài liệu Spec-First & `ARCHITECTURE.md`, hợp đồng HTTP `docs/api-may-chu.md`, sổ tay vận hành, ma trận 26 màn hình PC, cảm biến `spec.test.mjs`, nhóm `ui` nhẹ và thống kê `pass@k`/`pass^k` | v8 |

Ghi chú: gói đề zip và luyện theo Part được gộp trước tag `v2.4.0` nên có trong bản này, dù mục `2.4.0` của `CHANGELOG.md` không ghi riêng.

## Thứ tự

Sửa cái đang hỏng trước, rồi giọng đọc nhanh, gộp "Đề & sách" với luyện đề, Oxford trỏ ảnh, cài đặt chắc chắn, điều hướng. Sau `2.5.0` mới quay lại hiệu chuẩn điểm.

```mermaid
flowchart LR
    A["v8-0 Sửa lỗi đang hỏng"] --> B["v8-1 Giọng đọc nhanh"]
    B --> C["v8-2 Đề & sách, luyện đề"]
    C --> D["v8-3 Oxford trỏ ảnh"]
    D --> E["v8-4 Cài đặt chắc chắn"]
    E --> F["v8-5 Điều hướng"]
    F --> G["Phát hành 2.5.0"]
    G --> H["Sau đó: hiệu chuẩn điểm"]
```

## v8-0: Sửa lỗi đang hỏng (xong, PR #51)

- Nút nghe trong Từ điển Hình ảnh.
- Ghi chú không mất chữ chưa lưu khi đổi ghi chú, lọc, tìm hay khi dữ liệu đổi.
- Đề phiếu trả lời: "Làm từng câu" nói rõ câu nằm ở đâu.
- `oxford-merge` không làm mất số trên tranh; id ổn định, không ghi đè khi gộp lại.
- Cập nhật nguyên tử: không để tệp ghi dở.
- Báo sớm "chưa hỗ trợ" trên Mac Intel, macOS dưới 14 và Windows ARM64.
- Test cài đặt kín (không phụ thuộc máy), chạy được trên macOS, Linux.
- CI chạy cả trên Ubuntu bên cạnh Windows.

## v8-1: Giọng đọc nhanh

**Ngân sách độ trễ:** khi đã nạp sẵn, từ lúc bấm tới lúc có tiếng dưới 300 ms cho một từ và dưới 600 ms cho câu đầu; lần đầu sau khi mở ứng dụng dưới 2 giây.

**Lô A (PR #52):** nạp sẵn Kokoro lúc khởi động; băm mô hình một lần cho mỗi tệp; giữ phiên 30 phút; tra cache trước khi phiên âm; không chờ danh sách giọng của hệ điều hành; huỷ yêu cầu đã cũ; tải trước thẻ kế tiếp; giới hạn ONNX 4 luồng, không quay chờ.

**Lô C (PR #52):** phát đoạn dài theo từng câu, bỏ đường lùi 800 ký tự.

**Lô B (đã đo trên máy người học ngày 01/01/2027, đã gộp cục bộ vào `main`):**

- Giọng đọc: Kokoro `q8f16` (86 MB) không câu nào NaN trong 96 câu trên 4 giọng (`fp16` phải thử lại 10/96), Whisper nghe lại sai `0,40%` (giọng Mỹ) và `1,19%` (giọng Anh), ngang `fp16`, tốt hơn `int8` (`1,98%`, `2,37%`). Giao diện chọn sẵn `q8f16`; vẫn chọn được `fp16`, `int8`.
- Sửa phiên âm từ vay mượn có dấu (`résumé`, `café`, `entrée`…), `CACHE_TAG = v4`.
- Whisper, 41 clip: `large-v3-turbo` beam 5 WER `2,90%` so với `small` beam 5 `4,41%` (ít lỗi hơn 34,1%; nói tự nhiên `2,94%` so với `6,37%`; sign test theo tệp `p = 0,0574`, chưa tới ngưỡng 0,05), giữ `28/34` từ đệm của người thật, gắn cờ tiếng Việt `5/5`, không gắn nhầm câu tiếng Anh nào (`0/34`), đỉnh RAM `1,95 GB`.
- Không chọn `medium` beam 5 (`4,95%`, tệ hơn `small`). Giữ `beam_size = 5`: `small` beam 1 (`6,02%`) tệ hơn có ý nghĩa (`p = 0,0391`).
- Encoder chạy một lần thay vì hai cho `detect_language` và `transcribe` (lượt còn lại, tính trong `detect_language`, chiếm 78% thời gian ở `large-v3-turbo`). Bảng `Whisper: tốc độ` trong `.tmp/bench-tts-whisper/ket-qua.md` đo trước khi sửa lặp encoder.
- Cài đặt → Nói & Viết có chọn và tải mô hình Whisper.
- **Còn chờ CPU rảnh (< 20%):** đo độ trễ `q8f16`; đo phân tích cao độ (`pyin`) chạy song song với ASR.

**Đo:** script `do-tre-giong-doc.py` (người học chạy trên máy mình, không nằm trong repo); Speaking dùng `engine/scripts/bench_pipeline.py`.

## v8-2: Đề & sách, luyện đề (PR #54)

- Một trang với một nút "+ Thêm", ba tab: Đề thi, Bài tập buổi học, Sách.
- Thẻ đề có: Thi thật, Luyện theo Part, Xem lại lần cuối, nút ⋯.
- Xem lại được mọi lần làm; lỗi sai lọc theo đề; điểm nhập tay bị khoá khi đề đã chấm tự động.

**Xong khi:** từ lúc mở ứng dụng tới câu đầu tiên của một đề ETS chỉ mất 2 lần bấm.

## v8-3: Oxford trỏ ảnh

**Lô 0, mã (PR #55):** lược đồ `marks` và `focus`; nút số trên tranh; ảnh nhỏ trên thẻ ôn có viền vùng hình; tấm lọc đỏ; kiểm tự động (`tools/visual-dict/oxford-check.mjs`); công cụ lấy toạ độ (`#/visual-dict?toado=1`).

**Lô 1, dữ liệu thật:** chạy thử Stage 11 trên máy người học và đo tỉ lệ nhận ra số (Windows OCR cho chữ và số, bộ dò vết mực nhỏ cho số bị sót, bảng rà soát); đạt thì làm tiếp từng Phần.

Dữ liệu sách không bao giờ vào repo.

## v8-4: Cài đặt chắc chắn (PR #56)

- Một chỗ tắt Nhịp: `tools/install.mjs --chi-tat`, trình cài Inno gọi lệnh này.
- Một chỗ gọi Windows PowerShell: `tools/lib/ps.mjs`.
- Cookie đăng nhập theo cổng.
- `tools/server.mjs --data` không nhận nhầm Nhịp của thư mục dữ liệu khác.
- Cập nhật xoá tệp mã cũ mà bản mới đã bỏ.

Ma trận CI cho test trình cài trên Windows, macOS do việc thử chân dung, trình cài (PR #53, đã gộp) phụ trách.

## v8-5: Điều hướng

- Nhóm thanh điều hướng: Hôm nay, Luyện, Kho, Tiến độ, Khác.
- Mỗi trang một tên, dùng thống nhất ở mọi chỗ.
- Vài sửa nhỏ về hiệu năng.

**Xong khi:** mỗi trang chỉ có một tên; `tools/ui-smoke.py` đạt.

## Thu nhỏ hoặc hoãn từ v7

| Chặng v7 | Quyết định | Phần vẫn giữ |
| --- | --- | --- |
| v7-1 Chấm bài đáng tin | Hoãn thang 0–200 mới và bộ mẫu vàng tới sau `2.5.0` | Kiểm trong mã: `quote` phải có trong lời nói, bài viết và `timestamp_s` nằm trong độ dài câu trả lời; một nguồn cho `WORD_BUDGETS`; lỗi báo đúng tên (hết giờ, hết lượt, MCP không chạy) |
| v7-2 Nhận diện phát âm | Hoãn tín hiệu GOP thứ hai và bộ phát hiện âm cuối | Không có |
| v7-3 Giọng đọc tự nhiên | Xong ở `2.4.0`; tăng tốc ở v8-1 | |
| v7-4 Bộ từ tự soạn 4.000 từ | Dừng mở rộng 4.000 từ; lô thử 50 từ nghĩa Việt TSL đã qua chấm mù (`47 ĐẠT · 3 YẾU · 0 SAI`, đã trau chuốt 3 mục yếu) và gộp vào `data/tu-dien-hoc-tap.js` (tổng 150 từ, 274 câu ví dụ) | Trọng tâm từ vựng chuyển sang Oxford và 4800 có trỏ ảnh (v8-3) và nâng cấp học từ vựng (Hướng B) |
| v7-5 Chuyển động | Xong ở `2.4.0` | |
| v7-6 Ổn định và E2E | Phần lớn xong ở `2.4.0` | Chạy E2E trên CI chuyển sang mục CI theo sau |

Chi tiết từng chặng v7 vẫn đọc được ở `docs/luu-tru/ke-hoach-v7.md`; quyết định ở bảng trên là bản đang dùng.

## CI theo sau

Cả bốn việc đã có trong `.github/workflows/` (#78, đã gộp; đường phát hành mới chạy thật lần đầu ở `2.10.0`):

- Thêm job macOS cho test cài đặt.
- Bật `NHIP_TEST_WINDOWS` trên một job Windows.
- Thêm job Ubuntu chạy `tools/ui-smoke.py` và `tools/features-e2e.py`.
- Chặn phát hành gói macOS khi test macOS chưa đạt ở đúng commit được gắn tag.

## Phát hành 2.5.0

Phát hành `2.5.0` sau khi mọi PR v8 đã gộp. Người học duyệt trước khi đăng bản phát hành.

## Không làm

- Không dùng dịch vụ chấm hay giọng đọc trên mây trong bản phát hành; giọng nói người học không rời máy.
- Không phát hành bất cứ thứ gì trích từ sách (4800 Visual TOEIC Words, The Oxford Picture Dictionary): ảnh, trang, danh sách từ kèm nghĩa. Dữ liệu sách chỉ ở máy người học.
- Không dùng thư viện GPL, LGPL hay phi thương mại.
- Không quy điểm âm vị ra điểm 0–200.
