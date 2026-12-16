# Kết quả kiểm thử theo vai, 16/12/2026

Bản 2.4.0, nhánh `test/v8-persona-bo-cai` (tách từ `fix/v8-0-loi-dang-hong` của PR #51, commit ab31332). Vai và kịch bản: `README.md`
cùng thư mục. Bảng kiểm thử bộ cài Windows, macOS: `docs/kiem-thu-cai-dat.md`.

## Đã chạy bằng cách nào, chưa chạy được gì

- **Giao diện thật, máy chủ thật:** máy kiểm thử không tải được trình duyệt cho Playwright (cdn.playwright.dev bị chặn), nên mọi kịch bản
  chạy bằng DOM giả (jsdom) nạp đúng `index.html` và `js/` của ứng dụng, nối với `tools/server.mjs` thật và bộ máy Nói & Viết thật
  (`engine/`) trên thư mục dữ liệu tạm. Bàn phím giả lập bằng sự kiện keydown. Một số điểm kiểm bằng đọc mã (ghi rõ ở từng lỗi).
  Script kiểm thử để ngoài kho (cần jsdom; kho không thêm phụ thuộc).
- **Không có giọng Kokoro và mô hình Whisper:** huggingface.co bị chặn, nên chưa kiểm chất lượng giọng mẫu, chấm phát âm, độ trễ.
  Độ trễ Kokoro trên máy Windows đo ở việc riêng.
- **Cần máy thật, kiểm tay:** NVDA, VoiceOver, micro thật, giao diện vẽ trên Edge/Chrome/Safari thật, Excel tiếng Việt thật. Danh sách
  ở cuối mỗi mảng dưới đây và trong `docs/kiem-thu-cai-dat.md`.
- **Dữ liệu thử tự soạn:** đề, âm thanh (sóng sin, tiếng nói tổng hợp), ảnh, danh sách từ. Không dùng đề ETS hay sách có bản quyền.

## Tóm tắt

Không có lỗi P0 (mất dữ liệu, không mở được, không làm tiếp được). Sáu lỗi P1 nằm ở Viết, Từ vựng (thêm sách) và Luyện đề (thêm đề).

| Mảng | P1 | P2 | P3 | Tổng |
| --- | --- | --- | --- | --- |
| Nói (Speaking) (NOI) | 0 | 10 | 2 | 12 |
| Viết (Writing) (VIET) | 1 | 5 | 4 | 10 |
| Từ vựng, thêm sách (TV) | 3 | 5 | 5 | 13 |
| Luyện đề, thêm đề (LD) | 2 | 6 | 3 | 11 |
| Bàn phím và trình đọc màn hình (cả bốn mảng) (BP) | 0 | 9 | 7 | 16 |
| **Cộng** | **6** | **35** | **21** | **62** |

Bộ cài và trình mở có thêm 4 lỗi (1 P1, 2 P2, 1 P3; mục Bộ cài dưới đây), không tính trong bảng trên.

### P1: sửa trước

| Mã | Mảng | Lỗi |
| --- | --- | --- |
| VIET-1 | Viết (Writing) | Tải lại hoặc đóng tab giữa bài thì không làm tiếp được: phải làm lại từ Câu 1, phiên cũ treo "Đang làm" |
| TV-1 | Từ vựng, thêm sách | CSV từ Excel tiếng Việt (mã ANSI Windows-1258) bị lưu thành chữ hỏng "����", không cảnh báo |
| TV-2 | Từ vựng, thêm sách | "Thêm sách" thực chất là "thay sách": nhập gói thứ hai làm sách đầu biến khỏi ứng dụng, không có nút khôi phục |
| TV-4 | Từ vựng, thêm sách | Giáo viên không có đường nào tự "thêm sách" mà không dùng dòng lệnh; lối vào khó thấy, chữ khó hiểu |
| LD-1 | Luyện đề, thêm đề | Đề tạo ở trang "Tạo đề thi thử" có PDF đề in thì không đóng gói được |
| LD-3 | Luyện đề, thêm đề | "Làm lại câu sai" và "Ôn xoáy" với câu nghe của đề thi thử không có tiếng, chữ hướng dẫn bảo "đọc câu trong sách" |

Chỗ trong mã:
- **VIET-1:** `js/features/sw-writing-practice.js:823-861` (`beginExam` luôn tạo lượt mới), `:462-525` (màn bắt đầu không có lối làm tiếp).
- **TV-1:** `js/core/utils.js:174-180` (`readFileAsText`) đọc tệp bằng UTF-8, không nhận ra Windows-1258, không cảnh báo chữ hỏng.
- **TV-2:** `tools/lib/visual-dict-pack.mjs` `installPackage` thay cả thư mục `tai-lieu/visual-toeic`; `js/features/visual-dict.js:185-192`.
- **TV-4:** chỉ có lối dựng sách bằng dòng lệnh (`tools/visual-dict.mjs build`, `tools/visual-dict/README.md`); ô chọn tệp chỉ nhận `.zip`.
- **LD-1:** `tools/lib/exam-pack.mjs:15` `FILE_RE` không nhận `.pdf`; `collectRefs` (dòng 77–81) ném lỗi.
- **LD-3:** `js/features/quiz.js:52-54`, `js/features/mistakes.js:115,143` chỉ phát `q.audio`, đề băng liền không có; nút ở `js/features/exam.js:893-897`.

### P2

| Mã | Mảng | Lỗi |
| --- | --- | --- |
| NOI-1 | Nói (Speaking) | Không có giọng mẫu cho câu đọc to (Q1–2), không có chữ nào nói về Kokoro |
| NOI-2 | Nói (Speaking) | Đề nói và hướng dẫn đọc bằng `speechSynthesis` trực tiếp: bỏ qua Kokoro, không báo khi không phát được, Q8–10 không có chữ câu hỏi |
| NOI-3 | Nói (Speaking) | Bài làm dở không làm tiếp được; màn xem lại gọi 7 câu chưa làm là "câu chưa tốt" |
| NOI-4 | Nói (Speaking) | Câu phân tích lỗi do máy bị tính là "câu chưa tốt" |
| NOI-5 | Nói (Speaking) | Lần phân tích đầu tải mô hình Whisper ngầm, không báo dung lượng hay tiến độ; lỗi mạng chập chờn hiện "lỗi kỹ thuật… báo lỗi" |
| NOI-6 | Nói (Speaking) | Hướng dẫn mic bị chặn bảo bấm "ổ khoá cạnh thanh địa chỉ", nhưng Nhịp mở bằng cửa sổ ứng dụng không có thanh địa chỉ |
| NOI-7 | Nói (Speaking) | Bộ máy chưa cài: hiện hướng dẫn của cả hai hệ điều hành, "Chép lệnh" chép lệnh Windows kể cả trên Mac |
| NOI-8 | Nói (Speaking) | Bộ máy khởi động chậm: 2 phút màn tĩnh rồi bị giết ở giây 120, lời báo không chỉ cách làm |
| NOI-9 | Nói (Speaking) | Bàn phím và trình đọc màn hình: không báo chuyển pha hay giờ còn lại, tiêu điểm không đặt vào nút ở màn tạm dừng và màn hướng dẫn |
| NOI-10 | Nói (Speaking) | Đề video có tên tiếng Việt bị đổi thành slug và không đổi tên được |
| VIET-2 | Viết (Writing) | Thêm đề từ .docx soạn kiểu Việt: không nhận từ cho sẵn khi nhãn là "Câu 1:", "Q1.", "(1)"; câu 8 dính "Câu 8:" |
| VIET-3 | Viết (Writing) | Ảnh đầu trang (logo trường) làm lệch tranh Câu 1–5, tranh câu 5 bị bỏ, đề vẫn thành "Sẵn sàng" |
| VIET-4 | Viết (Writing) | Trang "Xem & sửa đề" không có cách thêm hoặc dán tranh cho câu thiếu tranh |
| VIET-5 | Viết (Writing) | Đồng hồ không đọc được bằng trình đọc màn hình; hết giờ tự chuyển phần không có lời báo |
| VIET-6 | Viết (Writing) | Chỉ dùng bàn phím: không có phím chuyển câu/nộp, phải Shift+Tab 11 lần từ ô viết tới "Câu tiếp" |
| TV-3 | Từ vựng, thêm sách | Hộp "Thay dữ liệu sách" hỏi trước khi kiểm gói và không nói gói mới chứa gì, sẽ thay sách nào |
| TV-5 | Từ vựng, thêm sách | Sách tự dựng bị gắn nhãn "4800 Visual TOEIC" (hoặc nhãn thô); mặt sau thẻ ghi cứng "4800 Visual TOEIC · Unit" cho mọi sách |
| TV-6 | Từ vựng, thêm sách | Thông báo lỗi gói sách là chữ kỹ thuật và lặp chữ |
| TV-7 | Từ vựng, thêm sách | Không có Kokoro và máy không có giọng tiếng Anh: bấm nghe vẫn "thành công", không nhắc gì (có thể bị đọc bằng giọng Việt hoặc im) |
| TV-8 | Từ vựng, thêm sách | Phím một chữ (1, 2, R, Space) trong Ôn tập có thể bị NVDA chế độ duyệt nuốt mất (nghi ngờ, cần NVDA thật) |
| LD-2 | Luyện đề, thêm đề | Không có nút "Xuất gói đề" cho đề Nghe–Đọc; lệnh trong Hướng dẫn trỏ tới buổi ETS mặc định |
| LD-4 | Luyện đề, thêm đề | Nhập gói đề hỏi trước khi đọc gói: không biết đề gì, có thay đề đang có, có trùng ngày |
| LD-5 | Luyện đề, thêm đề | Bài thi làm dở không hiện ở đâu ngoài chính phòng thi |
| LD-6 | Luyện đề, thêm đề | Ở chế độ Luyện, đồng hồ phần đọc vẫn chạy khi rời trang, không có nút tạm dừng |
| LD-7 | Luyện đề, thêm đề | Bảng đề có lỗi: nút "Tiếp tục" vẫn bật, lỗi không báo hết một lần, số hàng lệch Excel |
| LD-9 | Luyện đề, thêm đề | Gói đề bị nén lại (deflate) báo "nhip-goi-de.json không đọc được" |
| BP-1 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Phòng luyện Speaking làm mất tiêu điểm về `<body>` sau mỗi lần đổi màn |
| BP-2 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Đổi pha Speaking (Chuẩn bị / Đang ghi âm / Hết giờ) không được đọc; đồng hồ không có nhãn |
| BP-3 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Phòng luyện Writing không báo sắp hết giờ, hết giờ chuyển phần im lặng |
| BP-4 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Writing: nút "Câu tiếp"/"Nộp bài Writing" đứng trước ô viết, Tab từ ô viết đi ra khỏi bài |
| BP-5 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Phòng thi: chọn đáp án bằng phím A–D (và M đánh dấu) không có phản hồi cho trình đọc màn hình |
| BP-6 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Phòng thi: mũi tên trái/phải trên một đáp án (role=radio) đổi câu thay vì đổi đáp án |
| BP-7 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Trên Mac mọi chữ hướng dẫn vẫn ghi "Ctrl" (⌘K vẫn chạy) |
| BP-8 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Chép chính tả: phím Ctrl ← (lùi 2 giây) và Ctrl → (hiện đáp án) không dùng được trên Mac; F1 trên Mac là phím độ sáng |
| BP-9 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Trang Nói & Viết lúc bộ máy đang khởi động vẽ lại cả trang mỗi 2 giây, làm mất tiêu điểm |

### P3

| Mã | Mảng | Lỗi |
| --- | --- | --- |
| NOI-11 | Nói (Speaking) | "Mở PowerShell, gõ claude" hiện cả trên macOS |
| NOI-12 | Nói (Speaking) | Khi trình duyệt đang hỏi quyền mic, màn bắt đầu không báo gì |
| VIET-7 | Viết (Writing) | "Luyện lại câu chưa tốt" bỏ qua số đo khách quan khi chưa chấm AI |
| VIET-8 | Viết (Writing) | Chữ hướng dẫn lệch với nút, phím và hệ điều hành |
| VIET-9 | Viết (Writing) | Báo lỗi tệp khi thêm đề còn thiếu cách xử lý |
| VIET-10 | Viết (Writing) | Chưa có Claude thì khối chấm không chỉ sang "Tự rà rubric (không cần AI)" |
| TV-9 | Từ vựng, thêm sách | Nhập 40 từ nhưng Ôn tập chỉ báo "15 thẻ mới", không nói 25 thẻ còn chờ |
| TV-10 | Từ vựng, thêm sách | Thoát sớm "Nhịp nhanh" vẫn chúc mừng "Đã giữ nhịp hôm nay… hoàn thành nhịp ngắn" |
| TV-11 | Từ vựng, thêm sách | Bộ từ gốc 400 từ phải bấm "Nhập Stage" 10 lần |
| TV-12 | Từ vựng, thêm sách | CSV: dòng trùng trong cùng tệp làm mất nghĩa thứ hai; dòng thiếu từ bị bỏ mà không nói |
| TV-13 | Từ vựng, thêm sách | Kết quả tìm trong sách hiện "tr." trống khi gói không có `bookPage` |
| LD-8 | Luyện đề, thêm đề | Trang Tạo đề: hỏi những thứ sẽ bị bỏ, báo trùng ngày muộn, chữ kỹ thuật |
| LD-10 | Luyện đề, thêm đề | Trang "Làm" (từng câu) của đề thi thử hiện luật của phòng thi |
| LD-11 | Luyện đề, thêm đề | Nộp sớm thì câu đọc bỏ trống bị xếp "Thiếu thời gian"; Luyện theo Part khó tìm |
| BP-10 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Menu "Thêm mới" và "⋯": Tab ra khỏi menu vẫn để menu mở, `aria-expanded="true"` |
| BP-11 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Panel "Nhập nhiều từ": hai tab có `role=tab` nhưng thiếu tabpanel, aria-controls, phím mũi tên |
| BP-12 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Hộp "Nộp bài?" của phòng thi: Esc/"Quay lại" trả tiêu điểm về tiêu đề câu, không về nút "Finish test" |
| BP-13 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Writing: `role="navigation"` cho dãy nút Câu 1–5 dùng `aria-pressed` |
| BP-14 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Trên Mac, Ctrl+K trong ô nhập mở bảng lệnh thay vì xoá tới cuối dòng |
| BP-15 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Tranh và tài liệu câu 8–10 chỉ có alt chung chung |
| BP-16 | Bàn phím và trình đọc màn hình (cả bốn mảng) | Đề có giờ đọc ≤ 5 phút đọc "Còn 5 phút" ngay khi vào thi |

## Bộ cài (Windows, macOS)

Kiểm bằng `tools/tests/cai-dat-tinh-huong.test.mjs` (trong `npm run check`) và `tools/install-cases-e2e.mjs` (máy Windows, macOS thật
trên GitHub Actions). Lỗi đã biết được ghi là `todo` / ▲: không làm lượt kiểm trượt, tự báo khi đã sửa.

Trạng thái (16/12): CAI-1, CAI-2, CAI-4, CAI-5 đã sửa ở PR #60, vào bản 2.5.0. Còn một phần của CAI-1: thư mục cài dở do trình cài
2.4.0 trở về trước để lại thì trình gỡ vẫn từ chối; chạy lại trình cài 2.5 thì cài tiếp được. CAI-3, CAI-6 vẫn là ghi chú.

| Mã | Mức | Lỗi | Chỗ trong mã |
| --- | --- | --- | --- |
| CAI-1 | P1 | Lần cài đầu dừng giữa chừng (ổ đầy, đóng cửa sổ, mất điện) để lại thư mục cài dở không có `.nhip-cai-dat.json`. Chạy lại trình cài bị từ chối "đã có tệp khác (không phải Nhịp): chọn thư mục khác bằng --target"; người nhấp đúp không truyền được `--target`. Trình gỡ cũng từ chối ("không phải thư mục cài Nhịp"). Thử với 3, 10, 40, 200 tệp đã chép: lần nào cũng kẹt. Người học V5 (ổ C ít chỗ) gặp đúng lỗi này. | `tools/install.mjs`: `copyApp` chạy trước `writeMarker`; `installRefusal`, `uninstallRefusal` dựa vào `isNhipDir`. Hướng sửa: ghi dấu nhận (kiểu "đang cài") trước khi chép, xoá cờ khi xong. |
| CAI-2 | P2 | Ổ đầy: trình cài in "Lỗi: ENOSPC: no space left on device, write", không nói cần bao nhiêu chỗ, không kiểm chỗ trống trước khi chép. | `tools/install.mjs`, `main` bắt lỗi chung `Lỗi: ${e.message}`. |
| CAI-4 | P2 | Trên máy macOS 15 Intel của GitHub Actions (job Tình huống, 16/12), trình mở dò thấy cổng 5180 trống nhưng máy chủ dừng vì cổng bận, người dùng thấy "Cổng 5180 đang bị chương trình khác dùng. Chạy với --port <cổng khác>.", điều người nhấp đúp không làm được. Chưa rõ tiến trình nào giữ cổng (lượt sau ghi danh sách tiến trình đang nghe); điều chắc chắn là trình mở không thử cổng kế. | `tools/launch.mjs:141-151` (`probe` trả "trong" với mọi lỗi kết nối, kể cả hết giờ), `:264-281` (máy chủ dừng thì báo lỗi, không thử cổng kế); thông báo ở `tools/server.mjs:1200`. Hướng sửa: máy chủ dừng vì EADDRINUSE thì thử cổng kế (tới 5189). |
| CAI-5 | P3 | Windows: "node" đầu tiên trên PATH là tệp bọc `node.cmd` hay `node.bat` (không phải `node.exe`) thì Cai-dat-Nhip.cmd dừng ngay ở dòng kiểm phiên bản Node.js: không in dòng nào, không cài, cửa sổ nhấp đúp đóng luôn. Ít gặp: Node.js cài từ nodejs.org hay winget là `node.exe`. Thấy khi chạy tình huống Node.js cũ trên máy Windows của GitHub Actions (16/12). | `tools/package.mjs:92` (mẫu Cai-dat-Nhip.cmd gọi thẳng `node -e "…"`; tệp .cmd gọi tệp .cmd mà thiếu `call` thì không quay lại). Hướng sửa: `call node -e "…"`. |
| CAI-3 | ghi chú | Windows: `tools/tai-node.ps1` (Invoke-WebRequest của PowerShell 5.1) đi theo proxy hệ thống, không đọc biến `HTTPS_PROXY`. Máy chỉ đặt proxy bằng biến môi trường thì không tự tải được Node.js (gói kèm `runtime\node.exe` không bị). | Kiểm tay; tình huống `proxy` của `install-cases-e2e.mjs` kiểm proxy hệ thống. |
| CAI-6 | ghi chú | Windows: trình cài luôn tạo lối tắt ở Desktop và Start Menu thật, bỏ qua biến `NHIP_LNK_DIRS` mà trình gỡ và bộ kiểm thử dùng để đổi chỗ. Chạy bộ kiểm cài đặt ở chế độ an toàn trên máy Windows của người phát triển sẽ để lại lối tắt thật, và kiểm thử tìm lối tắt sai chỗ. Người học không bị. Thấy trên máy Windows của GitHub Actions (16/12). | `tools/install.mjs:547` (`makeShortcuts` gọi từ `main` ở dòng 971 truyền `NHIP_LNK_DIRS: ''`), còn trình gỡ ở dòng 570 đọc biến này. Hướng sửa: `NHIP_LNK_DIRS: dirs ? dirs.join('\|') : (process.env.NHIP_LNK_DIRS \|\| '')`. Trong lúc chờ sửa, `install-cases-e2e.mjs` trên Windows chỉ tạo lối tắt khi chạy với `--ci`, đọc đường dẫn lối tắt từ dòng trình cài in ra và xoá chúng khi xong. |

Đạt trên máy kiểm thử (Linux) và máy thật của GitHub Actions (16/12): macOS 15, 26 (Apple Silicon), macOS 15 Intel, Windows Server 2022, 2025, Windows 11 ARM64:
- Cập nhật bị dừng giữa chừng (ổ đầy sau 40 tệp): mỗi tệp là bản cũ hay bản mới nguyên vẹn, không còn tệp `.moi`, dữ liệu học còn; chạy lại thì xong.
- Thư mục cài có dấu cách và chữ Việt (`Nguyễn Văn Minh/Học TOEIC (bản thử)/Nhịp`, cả NFC lẫn NFD): cài, mở, cập nhật, gỡ giữ dữ liệu.
- Nâng cấp 2.3.3 → 2.4.0 bằng trình cài thật: ngày học, tài liệu lớp, bài học còn; máy chủ mới đọc cơ sở dữ liệu cũ.
- macOS: gói tải về mang dấu com.apple.quarantine trên 568 tệp, bản cài và hai ứng dụng không mang dấu, mở bằng ứng dụng trong thư mục "Người dùng thử/Nhịp".
- macOS: Node.js v16 đứng đầu PATH thì trình cài bỏ qua, tải Node.js 24 đúng chip (arm64, x64), mã SHA-256 khớp.
- macOS: tải Node.js qua proxy `HTTPS_PROXY` được; proxy chặn thì báo lỗi mạng, không để bản cài dở.
- macOS: tài khoản thường mới (không thuộc nhóm admin) tự tải Node.js, cài vào ~/Nhip, ứng dụng ở ~/Applications, mở, gỡ, không hỏi mật khẩu quản trị.
- Windows: tài khoản thường mới (nhóm Users) chạy Cai-dat-Nhip.cmd, cài vào `%LOCALAPPDATA%\Programs\Nhip`, lối tắt trên Desktop của người đó, mở, gỡ bằng Go-cai-dat-Nhip.cmd, không cần quyền quản trị.
- Windows: tải Node.js qua proxy hệ thống được; proxy chặn thì báo lỗi mạng, không để bản cài dở.
- Windows: gói tải về mang dấu Zone.Identifier (ZoneId=3) trên 570 tệp, bản cài và lối tắt không mang dấu, mở bằng lối tắt; thư mục gói có chữ Việt.
- Windows: Node.js v16 đứng đầu PATH thì trình cài bỏ qua, tải Node.js 24 đúng chip (x64, ARM64), mã SHA-256 khớp, hai lối tắt trỏ `runtime\node.exe` của bản cài.
- Windows 11 ARM64: trình cài Nói & Viết từ chối ngay, nói rõ các phần khác của Nhịp vẫn dùng được, không để lại bộ máy cài dở; Nhịp vẫn mở.
- CAI-1 và CAI-2 tái hiện y như trên máy thật macOS (Apple Silicon và Intel) và Windows (Server 2022, 2025, Windows 11 ARM64).

## Chi tiết từng mảng

Mỗi lỗi ghi: vai, kịch bản, bước, mong đợi, thực tế, tệp và dòng mã. Mã kịch bản (S1, W2, T4, D1…) và vai (V1–V7) theo `README.md`.

### Nói (Speaking)

### 1. Bảng kịch bản

| Mã | Vai | Kết quả | Tóm tắt | Cách chạy |
| --- | --- | --- | --- | --- |
| S1 | V1 | **Lỗi** (NOI-1, NOI-2) | Thư viện rõ: đề mẫu "Sẵn sàng", có nút "Làm bài" và "Luyện câu". Nhưng **không có giọng mẫu** cho câu 1–2 ở đâu cả, không có chữ nào nói về Kokoro hay cách tải. Đề Q5–11 đọc bằng giọng trình duyệt, không dùng Kokoro. | `noi-a.mjs`, `noi-b.mjs full` (jsdom+máy chủ thật), đọc mã |
| S2 | V2 | **Đạt một phần** (NOI-4, NOI-5) | Giờ đúng ETS (bảng dưới). Nộp xong tự sang màn xem lại; "Bài đã làm" có bài. Không chấm được vì chưa có Claude: màn xem lại giải thích rõ và đưa lời nhắn MCP. Phân tích lỗi vì thiếu Whisper, lời báo chung chung; câu lỗi máy bị tính là "câu chưa tốt". | `noi-b.mjs full 20` (jsdom+máy chủ thật) |
| S3 | V3 | **Lỗi** (NOI-3) | Đóng tab ở câu 5: phiên còn với 4/11 bản ghi (không mất bài, không có phiên rỗng). Nhưng không có "Làm tiếp từ câu 5". Có hai lối: "Luyện lại 11 câu chưa tốt" (tính cả 7 câu chưa làm), hoặc "Làm lại đề này" (làm lại từ đầu). | `noi-b.mjs interrupt 20` (jsdom+máy chủ thật) |
| S4 | V1, V5 | **Đạt một phần** (NOI-6, NOI-12) | Lời báo tiếng Việt theo hệ điều hành cho NotAllowed, NotFound, NotReadable. Nút Bắt đầu bị khoá, không treo "Đang thu âm". Nhưng hướng dẫn nói "ổ khoá cạnh thanh địa chỉ", trong khi Nhịp mở bằng cửa sổ `--app` không có thanh địa chỉ. | `noi-c.mjs` (jsdom, giả getUserMedia + UA Win/Mac), đọc mã |
| S5 | V4 | **Đạt một phần** (NOI-10) | Tệp .txt và tệp .mp4 giả đều bị từ chối với lời rõ. Video tự dựng 20 giây được nhận, có cảnh báo ngắn/360p, không tìm thấy bíp. Thư viện hiện "Thiếu mốc" và "Đánh mốc video". Tên có dấu bị đổi thành slug và không đổi tên được. Chưa thử được thanh tiến độ và tệp rất lớn. | `noi-c.mjs`, `noi-d.mjs` (API + jsdom), video tự tạo bằng ffmpeg testsrc |
| S6 | V7 | **Lỗi** (NOI-9) | Các nút có nhãn chữ, quét a11y không thấy lỗi. Nhưng đồng hồ và nhãn pha không ở vùng aria-live. Tiêu điểm không được đặt vào các nút ở màn tạm dừng và màn hướng dẫn. | `noi-c.mjs` + `noi-b.mjs` (theo dõi activeElement), đọc mã |
| N2 (chưa cài) | V5 | **Lỗi** (NOI-7) | Hiện cả hướng dẫn Windows lẫn macOS. Nút chính "Chép lệnh" chép lệnh PowerShell kể cả trên Mac. | `noi-n2.mjs missing` (createServer với bộ máy "missing", UA Mac/Win) |
| N2 (chậm) | V5 | **Lỗi** (NOI-8) | Màn tĩnh 2 phút, không đếm giờ. Ở giây 120 máy chủ giết bộ máy, giao diện báo "Gặp lỗi … khởi động quá 120 giây". | `noi-n2.mjs slow` (tiến trình `sleep 400` giả bộ máy) |

**Giờ chuẩn bị/nói đo được (S2)** — giá trị đồng hồ lúc bắt đầu mỗi pha. Đúng cấu trúc ETS và đúng `docs/ADR-006`/`manifest.json`:

| Câu | Đọc tài liệu | Chuẩn bị | Nói |
| --- | --- | --- | --- |
| Q1–2 Đọc to | | 45 s | 45 s |
| Q3–4 Tả ảnh | | 45 s | 30 s |
| Q5–7 Trả lời câu hỏi | | 3 s | 15 / 15 / 30 s |
| Q8–10 Dùng thông tin | 45 s (một lần, trước Q8) | 3 s | 15 / 15 / 30 s (Q10 phát 2 lần) |
| Q11 Nêu quan điểm | | 45 s | 60 s |

Màn Directions đúng thứ tự trước mỗi phần. Có 0,5 s ghi thêm sau giờ nói để đo nói quá giờ, nhãn hiện "Hết giờ".
(Brief ghi "Q8–10 3s đọc thông tin". Mã và ETS dùng 45 s đọc rồi 3 s chuẩn bị mỗi câu, nên tôi coi mã là đúng.)

### 2. Danh sách lỗi

#### NOI-1. Không có giọng mẫu cho câu đọc to (Q1–2), không có chữ nào nói về Kokoro — P2
- **Vai, kịch bản:** V1 (nghe yếu), S1.
- **Bước:** Nói & Viết → Đề luyện số 1 → Làm bài → câu 1. Sau khi nộp: màn xem lại, câu 1.
- **Mong đợi:** Có nút nghe đoạn văn đọc mẫu (Kokoro, hoặc giọng trình duyệt nếu thiếu). Hoặc có lời giải thích "chưa tải giọng Kokoro" kèm nút hay đường dẫn tải.
- **Thực tế:** Phòng luyện chỉ hiện chữ đoạn văn. Màn xem lại có "Nghe" (bản ghi của mình), "Tự rà rubric", "Gợi ý sát đề / cụm từ ăn điểm" nhưng không có đọc mẫu. Không trang nào trong luồng Speaking nhắc tới Kokoro hay cách tải.
- **Bằng chứng:** `grep -rn "ttsSpeak\|TA.speech" js/features/sw-*.js` không ra kết quả nào. Kokoro chỉ được gọi qua `js/core/speech.js:331-366` (`tryNeural`), mà luồng Speaking không dùng. Màn xem lại (log `noi-b full`) không có nút đọc mẫu.
- **Xác nhận:** jsdom+máy chủ thật (chữ màn phòng luyện, màn xem lại) và đọc mã.
- **Đề xuất:** Thêm nút "Nghe mẫu (chậm/thường)" cho Q1–2 ở màn xem lại, và ở chế độ tự luyện trước giờ chuẩn bị. Gọi `TA.speech` (Kokoro → giọng trình duyệt). Khi Kokoro chưa có, hiện một dòng "Giọng tự nhiên chưa tải — Cài đặt › Giọng đọc" thay vì im lặng.

#### NOI-2. Đề nói và hướng dẫn đọc bằng `speechSynthesis` trực tiếp: bỏ qua Kokoro, không báo khi không phát được, Q8–10 không có chữ câu hỏi — P2
- **Vai, kịch bản:** V1, V5, S1/S2.
- **Bước:** Làm bài tới Q5 (nghe tình huống), Q8–10 (nghe câu hỏi), Q11, và các màn Directions.
- **Mong đợi:** Dùng chung bộ đọc của ứng dụng (Kokoro nếu đã cài, nếu không thì giọng tiếng Anh của máy). Nếu máy không có giọng tiếng Anh hoặc không phát được thì báo, và cho xem chữ câu hỏi.
- **Thực tế:** `speakText` dùng thẳng `window.speechSynthesis`. Nó chọn giọng `en-*` đầu tiên, nếu không có thì dùng giọng mặc định của máy (Windows tiếng Việt có thể là "An"). Khi không phát được, nó chờ watchdog tối đa 60 s rồi đi tiếp, không báo gì. Ở Q8–10 màn hình chỉ có "Nghe câu hỏi (câu 8)." Nếu không có tiếng, người học không biết câu hỏi là gì mà vẫn bị tính giờ. Kokoro (nếu đã cài cho Từ vựng) không được dùng.
- **Bằng chứng:** `js/features/sw-speaking-practice.js:485-532` (speakText; watchdog `maxMs` dòng 521, tới 60 s); `:966-978` (Q8–10 chỉ hiện dòng gợi ý ở dòng 972, không có `question_text`); log `noi-b full`: stage Q8 = "Respond using the information provided Nghe câu hỏi (câu 8)."
- **Xác nhận:** Đọc mã, cộng jsdom+máy chủ thật cho phần chữ hiển thị. Chưa nghe được âm thanh thật.
- **Đề xuất:** Thay `speakText` bằng `TA.speech` (đã có fallback Kokoro → trình duyệt). Khi không có giọng `en-*`, hiện cảnh báo ở màn bắt đầu. Ở chế độ tự luyện, hiện chữ câu hỏi Q8–10 sau khi đọc, và cho "Nghe lại" (V1 cần).

#### NOI-3. Bài làm dở không làm tiếp được; màn xem lại gọi 7 câu chưa làm là "câu chưa tốt" — P2
- **Vai, kịch bản:** V3, S3.
- **Bước:** Làm bài với speed=20 → khi tới câu 5 thì phát `pagehide` và đóng cửa sổ → mở lại `#/sw?tab=attempts` → "Xem & chấm".
- **Mong đợi:** Thẻ bài ghi "Làm dở ở câu 5" và có nút "Làm tiếp câu 5–11" vào đúng phiên đó, hoặc nút "Làm lại".
- **Thực tế:** Phiên còn lại với "Đã ghi 4/11 câu" (tốt: không mất bài, không có phiên rỗng). Nhãn trạng thái là "Đang phân tích" hoặc "Lỗi phân tích", không phải "Chưa nộp". Nút chính là "Xem & chấm". Màn xem lại chỉ có "Luyện lại 11 câu chưa tốt" (`?q=1,…,11&self=1`, tạo một phiên luyện mới) và "Làm lại đề này" (từ đầu). Phòng luyện không có đường mở lại phiên cũ: nó luôn `POST /sessions` mới. Vì vậy bài thi thử của V3 bị tách thành hai phiên và không có điểm cả đề.
- **Bằng chứng:** `js/features/sw-speaking-practice.js:1236-1246` (luôn `POST /sessions` mới); `js/domain/sw-guide.js:416-420` (câu `status === 'pending'` bị tính là "chưa tốt"); log `noi-b interrupt`: "Luyện lại 11 câu chưa tốt … Đã ghi 4/11 câu".
- **Xác nhận:** jsdom+máy chủ thật.
- **Đề xuất:** Thêm `?resume=<session_id>` cho phòng luyện: bỏ qua câu đã có bản ghi rồi tải tiếp vào phiên cũ. API `POST /sessions/:id/items/:q` đã nhận được. Thẻ bài chưa có `completed_at` thì ghi "Chưa nộp · dừng ở câu N", nút chính là "Làm tiếp". Tách nhãn: "Làm tiếp N câu còn lại" khác với "Luyện lại câu chưa tốt".

#### NOI-4. Câu phân tích lỗi do máy bị tính là "câu chưa tốt" — P2
- **Vai, kịch bản:** V2, S2.
- **Bước:** Nộp đủ 11 câu khi máy chưa có mô hình Whisper → màn xem lại.
- **Mong đợi:** "Luyện lại câu chưa tốt" chỉ gồm câu bị chấm thấp, tự chấm thấp hoặc tự đánh dấu. Câu phân tích lỗi thì có nhắc riêng "phân tích lại".
- **Thực tế:** Nút ghi "Luyện lại 6 câu chưa tốt" với `q=1,2,3,4,7,10`, đúng là 6 câu "phân tích lỗi" vì thiếu mô hình. Người học (V2, còn 5 ngày) sẽ tưởng mình nói kém ở 6 câu đó và luyện lại vô ích.
- **Bằng chứng:** `js/domain/sw-guide.js:418` (`item.status === 'failed'` → weak). Log `noi-b full`: "Luyện lại 6 câu chưa tốt … Câu 1, 2, 3, 4, 7, 10 phân tích lỗi". Test `tools/tests/sw-p1b.test.mjs` không có ca `failed`.
- **Xác nhận:** jsdom+máy chủ thật.
- **Đề xuất:** Bỏ `failed` khỏi `weakQuestions`. Hiện nút riêng "Phân tích lại N câu lỗi" (đã có "Phân tích lại") và chỉ tính "chưa tốt" từ điểm.

#### NOI-5. Lần phân tích đầu tải mô hình Whisper ngầm, không báo dung lượng hay tiến độ; lỗi mạng chập chờn hiện "lỗi kỹ thuật… báo lỗi" — P2
- **Vai, kịch bản:** V5 (mạng chập chờn, ổ C ít chỗ), V2, S2.
- **Bước:** Nộp bài trên máy chưa có mô hình nhận dạng → chờ màn xem lại.
- **Mong đợi:** Trước lần đầu, ứng dụng báo "cần tải mô hình nhận dạng giọng nói (~… MB)", có tiến độ, có thể tải trước trong Cài đặt. Lỗi mạng thì hiện lời "kết nối mạng rồi bấm Phân tích lại".
- **Thực tế:** Bộ máy tự gọi huggingface.co khi phân tích (log proxy: 15 lần bị từ chối), giao diện chỉ hiện "Đang phân tích". Lỗi `ProxyError: 403 …` hiện là "Phân tích gặp lỗi kỹ thuật. Bấm Phân tích lại; nếu vẫn lỗi, mở Chi tiết kỹ thuật để báo lỗi." Bảng `ANALYSIS_ERROR_HINTS` chỉ nhận lỗi có chữ hugging face, LocalEntryNotFound, hoặc HF_HUB_OFFLINE. Nghĩa là máy mất mạng hẳn sẽ được báo đúng, nhưng các lỗi mạng chung (ProxyError, ConnectionError, ReadTimeout, ChunkedEncodingError, IncompleteRead khi đứt giữa chừng) thì không. Ứng dụng không có màn nào để tải trước mô hình Whisper: chỉ có lệnh CLI `models download`, và trình cài `Cai-dat-Noi-Viet.*` không tải nó.
- **Bằng chứng:** `js/domain/sw.js:335-361`; `engine/src/toeic_grader/pipeline/asr.py:64-78` (`download_root`, `local_files_only=False`); `engine/src/toeic_grader/cli/app.py:290`; `grep -i model Cai-dat-Noi-Viet.cmd tools/mac/cai-noi-viet.sh` không ra bước tải mô hình. Log `noi-b full`: "Chi tiết kỹ thuật ProxyError: 403 Forbidden".
- **Xác nhận:** jsdom+máy chủ thật (thông điệp quan sát được) và đọc mã. Lỗi proxy ở đây là đặc thù máy cloud, nhưng cùng một nhánh mã xử lý lỗi mạng chập chờn.
- **Đề xuất:** Mở rộng regex cho `ProxyError|ConnectionError|Timeout|ChunkedEncoding|IncompleteRead|SSLError` → "Không tải được mô hình nhận dạng (mạng)". Thêm mục "Mô hình nhận dạng giọng nói" ở Cài đặt, có kích thước, nút tải và tiến độ (giống Kokoro), và cho trình cài Nói & Viết hỏi có tải sẵn không.

#### NOI-6. Hướng dẫn mic bị chặn bảo bấm "ổ khoá cạnh thanh địa chỉ", nhưng Nhịp mở bằng cửa sổ ứng dụng không có thanh địa chỉ — P2
- **Vai, kịch bản:** V1, V5, S4 (và V6 trên Mac).
- **Bước:** Mở Nhịp bằng biểu tượng (Edge/Chrome `--app=`) → Nói & Viết → Làm bài → "Cho phép & kiểm tra mic" → bấm Chặn ở hộp hỏi quyền.
- **Mong đợi:** Hướng dẫn làm được trong đúng cửa sổ đang mở.
- **Thực tế:** Lời hiện ra (Windows): "Trình duyệt đang chặn mic. Bấm biểu tượng ổ khoá cạnh thanh địa chỉ, cho phép Micrô rồi thử lại. Vẫn bị chặn thì mở Cài đặt → Quyền riêng tư & bảo mật → Micrô…". Cửa sổ `--app` không có thanh địa chỉ. Chrome và Edge bản mới cũng đã thay ổ khoá bằng biểu tượng "Thông tin trang". Đường dẫn "Quyền riêng tư & bảo mật" là tên của Windows 11; Windows 10 (máy của V2) ghi "Quyền riêng tư". Phần còn lại tốt: Mac ghi đúng "Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Micrô", NotFound/NotReadable rõ ràng, nút Bắt đầu bị khoá, mic pill vẫn là "Mic tắt".
- **Bằng chứng:** `js/features/sw-recorder.js:166-187`; `tools/launch.mjs:177-198` (`--app=${url}`); log `noi-c`.
- **Xác nhận:** jsdom (chữ theo UA) và đọc mã. Cần thử tay trên máy thật để biết chỗ bấm đúng trong cửa sổ app.
- **Đề xuất:** Viết lời theo cửa sổ app: "Bấm ⋮ (góc trên phải) › Thông tin ứng dụng/Quyền trang › Micrô › Cho phép", hoặc chèn ảnh nhỏ. Ghi đường dẫn Windows 10 và 11 riêng. Thêm nút "Mở cài đặt micrô của Windows" (`ms-settings:privacy-microphone`, qua máy chủ).

#### NOI-7. Bộ máy chưa cài: hiện hướng dẫn của cả hai hệ điều hành, "Chép lệnh" chép lệnh Windows kể cả trên Mac — P2
- **Vai, kịch bản:** V5/V6, N2.
- **Bước:** Chạy máy chủ với bộ máy `missing` → mở `#/sw` với UA macOS, bấm "Chép lệnh". Sau đó mở thẳng `#/sw/speaking/pack:mock-001`.
- **Mong đợi:** Chỉ hiện đúng tệp cài theo hệ điều hành đang dùng, nút chép đúng lệnh.
- **Thực tế:** Thẻ hiện cả Windows (`%LOCALAPPDATA%\Programs\Nhip`, `Cai-dat-Noi-Viet.cmd`), macOS (`bash ~/Nhip/Cai-dat-Noi-Viet.command`) và "Hoặc mở Windows PowerShell… `.\Cai-dat-Noi-Viet.cmd --yes`". Trên Mac, nút chính "Chép lệnh" vẫn chép `.\Cai-dat-Noi-Viet.cmd --yes`. Lời đầu là "Chưa cài bộ máy Nói & Viết (engine/.venv).", một chữ kỹ thuật. Mở thẳng phòng luyện thì chỉ thấy "Không tải được đề Speaking — Chưa cài bộ máy Nói & Viết (engine/.venv)." với nút "Về Nói & Viết", không có cách cài.
- **Bằng chứng:** `js/features/sw.js:10` (`INSTALL_CMD` cố định), `:186-203`, `:483-486`; `js/core/sw.js:121`; log `noi-n2 missing`: "copied: .\Cai-dat-Noi-Viet.cmd --yes" với UA Mac.
- **Xác nhận:** jsdom+máy chủ thật (`createServer` với bộ máy missing).
- **Đề xuất:** Nhận hệ điều hành như `osName()` ở sw-recorder và chỉ hiện một khối. Trên Mac, nút chép lệnh `bash ~/Nhip/Cai-dat-Noi-Viet.command`. Bỏ "(engine/.venv)" khỏi lời cho người học. Màn lỗi của phòng luyện thêm liên kết tới thẻ hướng dẫn cài.

#### NOI-8. Bộ máy khởi động chậm: 2 phút màn tĩnh rồi bị giết ở giây 120, lời báo không chỉ cách làm — P2
- **Vai, kịch bản:** V5 (4 GB RAM, lần đầu mở, Defender quét thư mục venv), N2.
- **Bước:** Chạy máy chủ với bộ máy không bao giờ báo sẵn sàng (`sh -c "sleep 400"`) → mở `#/sw`, ghi lại ở giây 3, 30, 90, 118, 125.
- **Mong đợi:** Báo đang làm gì, đã chờ bao lâu, ước lượng. Máy chậm thì chờ thêm hoặc hỏi có chờ tiếp không.
- **Thực tế:** Từ giây 3 tới 118 màn không đổi: "Bộ máy Python đang nạp mô hình nhận dạng và phân tích… (tối đa 2 phút)". Lời này còn sai: bộ máy không nạp mô hình lúc khởi động (ở máy này nó sẵn sàng sau 0,5 s, mô hình chỉ nạp khi phân tích). Ở giây 120 máy chủ giết tiến trình. Giao diện hiện "Gặp lỗi — Không kết nối được bộ máy Nói & Viết — Bộ máy Nói & Viết khởi động quá 120 giây — Gợi ý: xem nhật ký … may-chu.log". Giới hạn 120 s cố định, không cấu hình được, nên một máy yếu luôn chậm hơn 120 s sẽ không bao giờ dùng được Nói & Viết.
- **Bằng chứng:** `tools/lib/engine.mjs:57` (`startTimeoutMs = 120000`), `:126-130`; `tools/server.mjs:1193` (không truyền thời hạn); `js/features/sw.js:179`, `:383-393`; log `/tmp/noi-n2-slow.log`.
- **Xác nhận:** jsdom+máy chủ thật (bộ máy giả).
- **Đề xuất:** Hiện "đã chờ 0:45" và một câu như "lần đầu trên máy chậm có thể mất 3–5 phút". Nâng hoặc làm thích ứng thời hạn (ví dụ lần đầu sau khi cài thì 5 phút), hoặc hỏi "Chờ thêm?" thay vì giết. Đổi lời "đang nạp mô hình" thành "đang mở bộ máy Python".

#### NOI-9. Bàn phím và trình đọc màn hình: không báo chuyển pha hay giờ còn lại, tiêu điểm không đặt vào nút ở màn tạm dừng và màn hướng dẫn — P2
- **Vai, kịch bản:** V7, S6.
- **Bước:** Bắt đầu làm bài → câu 3 → theo dõi vùng aria-live và `document.activeElement`. Bấm "Làm lại câu này" để tới màn "Đã tạm dừng ở câu N".
- **Mong đợi:** Mỗi lần chuyển pha (Chuẩn bị → Đang ghi âm → Hết giờ) có một thông báo ngắn. Giờ còn lại đọc được khi cần (có phím hoặc thông báo ở mốc 10 s), không đọc mỗi giây. Nút "Bỏ qua hướng dẫn" và "Làm lại câu N" nhận tiêu điểm.
- **Thực tế:** Trong phòng chỉ có hai vùng sống: `[data-sw-sp-note]` (role=status, chỉ dùng cho vài ghi chú) và chip mic ở màn bắt đầu. Đồng hồ `[data-sw-sp-timer]` và nhãn pha `[data-sw-sp-phase]` không nằm trong aria-live nào, nên người dùng NVDA chỉ có tiếng bíp. Màn hướng dẫn và màn tạm dừng không gọi `focus()`; chỉ hộp `askRedo` làm việc đó. Mỗi lần stage được vẽ lại bằng `innerHTML`, tiêu điểm rơi về body. Ảnh tả tranh Q3–4 có alt="Tranh câu 3", không mô tả gì: đây là giới hạn của dạng câu, nên báo rõ ở màn bắt đầu cho người khiếm thị. Quét a11y màn bắt đầu: 0 lỗi, nút đều có nhãn chữ.
- **Bằng chứng:** `js/features/sw-speaking-practice.js:96-118` (shell), `:1013-1022` (directions, không focus), `:1064-1074` và `:1192-1202` (màn tạm dừng, không focus), `:770` (askRedo có focus); log `noi-c` "timer aria-live? không | phase chip aria-live? không".
- **Xác nhận:** jsdom và đọc mã. Chưa nghe bằng NVDA thật.
- **Đề xuất:** Thêm một vùng `aria-live="polite"` ẩn, chỉ đọc khi đổi pha ("Câu 3. Chuẩn bị 45 giây", "Bắt đầu nói, 30 giây", "Còn 10 giây", "Hết giờ"). Focus vào nút chính mỗi khi vẽ màn có nút. Gán `role="timer"` cho đồng hồ.

#### NOI-10. Đề video có tên tiếng Việt bị đổi thành slug và không đổi tên được — P2
- **Vai, kịch bản:** V4, S5.
- **Bước:** Tải lên `Đề tự quay số 1.mp4` (video tự tạo bằng ffmpeg, 20 s) → xem thư viện.
- **Mong đợi:** Thư viện hiện "Đề tự quay số 1" và cho đổi tên.
- **Thực tế:** API trả về `"title":"Đề tự quay số 1"`, nhưng `/api/sw/exams` và thẻ thư viện hiện `de-tu-quay-so-1` với `"renamable":false`, nên thẻ không có nút "Đổi tên". (Phần còn lại tốt: tệp .txt → "Chỉ nhận file video …"; .mp4 giả → "File này không phải video hợp lệ hoặc bị hỏng"; có cảnh báo video ngắn, 360p; "Không tìm thấy tiếng bíp… Bạn đánh dấu tay"; thẻ ghi "Thiếu mốc · Chưa đủ 11 câu" kèm "Đánh mốc video".)
- **Bằng chứng:** log `noi-d`: `upload 200 "Đề tự quay số 1"` rồi `EXAMS [{"title":"de-tu-quay-so-1",…,"renamable":false}]`.
- **Xác nhận:** API + jsdom+máy chủ thật.
- **Đề xuất:** Lưu `title` của `finalize_video` vào tệp siêu dữ liệu của đề ngay khi nhập, không chờ tới lúc có tệp mốc. Cho đổi tên đề video.

#### NOI-11. "Mở PowerShell, gõ claude" hiện cả trên macOS — P3
- **Vai, kịch bản:** V3, V6, S2 (màn xem lại → Chấm tự động).
- **Thực tế:** "Claude Code chưa đăng nhập. Mở PowerShell, gõ claude rồi đăng nhập." cố định cho mọi hệ điều hành. Ngoài ra, nếu `claude auth status --json` không ra JSON (ví dụ bản Claude Code cũ) thì cũng báo "chưa đăng nhập".
- **Bằng chứng:** `engine/src/toeic_grader/grading/claude_code.py:117-124`.
- **Xác nhận:** Đọc mã, cộng quan sát chữ trong jsdom.
- **Đề xuất:** Dùng `sys.platform` để ghi "Terminal" trên macOS. Phân biệt "không đọc được trạng thái" với "chưa đăng nhập".

#### NOI-12. Khi trình duyệt đang hỏi quyền mic, màn bắt đầu không báo gì — P3
- **Vai, kịch bản:** V1, S4.
- **Bước:** `getUserMedia` không trả lời (hộp hỏi quyền đang mở) → bấm "Cho phép & kiểm tra mic", chờ 4 s.
- **Thực tế:** Vẫn hiện "Chưa bật mic — Bấm nút trên, nói thử vài từ…" và nút vẫn bấm được. Không có lời "Trình duyệt đang hỏi quyền: bấm Cho phép". Nút Bắt đầu bị khoá, nhưng gần nút đó không có lời giải thích vì sao.
- **Bằng chứng:** `js/features/sw-speaking-practice.js:862-876` (`micChecking = true` ở dòng 875, chỉ sau khi `init()` xong); log `noi-c` "[S4 win PENDING]".
- **Xác nhận:** jsdom.
- **Đề xuất:** Đặt trạng thái "Đang chờ bạn cho phép mic…" ngay khi gọi `init()`. Dưới nút Bắt đầu đang bị khoá, thêm dòng "Kiểm tra mic trước khi bắt đầu".

### Luyện đề Speaking: chỗ khó cụ thể theo từng bước và luồng đề xuất

Đây là phần làm rõ lỗi đã biết "luyện đề khó dùng, không trực quan" cho Speaking:
1. **Thư viện:** thẻ đề có "Làm bài" và "Luyện câu" nhưng không ghi thời lượng (~20 phút) và không nói trước là cần mic. Cùng trang còn có hai khung thêm đề rất dài (video, YouTube, Writing) nằm trên danh sách đề. V1 lần đầu mở phải cuộn qua cả hai mới tới đề.
2. **Màn bắt đầu:** người học phải đọc bốn gạch đầu dòng, bấm kiểm tra mic (bắt buộc, chờ 2,5 s), rồi tự chọn giữa khung chọn câu (gập), "Chế độ tự luyện" và "Directions". Nút Bắt đầu bị khoá mà không có lời giải thích bên cạnh (NOI-12).
3. **Trong bài:** nút "Làm lại câu này" ở thanh trên thực ra là *dừng* câu đang làm và mở màn "Đã tạm dừng". Tên nút không nói vậy, và không có cách tạm dừng thật (ví dụ V3 bị gọi giữa chừng).
4. **Sau khi nộp:** màn xem lại dài. Mỗi câu có bảng tự chấm 0–6, gợi ý, bài mẫu, cùng toàn văn lời nhắn MCP tiếng Anh/Việt. Điều V2 cần nhất (điểm, ba việc cần sửa) không nằm ở đầu trang. "Luyện lại N câu chưa tốt" lẫn câu lỗi máy (NOI-4) và câu chưa làm (NOI-3).
5. **Làm dở:** không làm tiếp được (NOI-3).

**Luồng đề xuất:** Chọn đề (thẻ ghi "11 câu · ~20 phút · cần mic") → màn "Kiểm tra mic" riêng, một nút, có chỉ dẫn cho cửa sổ app → chọn "Thi thử đủ 11 câu" hoặc "Luyện một phần" (hai nút lớn thay cho khung chọn câu gập) → làm bài, có nút "Tạm dừng" thật → nộp → màn tóm tắt (trạng thái phân tích, điểm hoặc lý do chưa chấm, nút "Làm tiếp/Luyện lại" đúng nghĩa) → chi tiết từng câu gập sẵn.

### 3. Những gì không chạy được ở đây, cần chạy tay trên máy thật (Windows 10/11, macOS)

- **Ghi âm thật:** AudioWorklet 16 kHz, đo mức mic, tiếng bíp, lệch giờ/giật âm (`timer_lag`, `capture_glitch`) trên máy 4 GB RAM (V5). Rút tai nghe hoặc Bluetooth ngủ giữa lúc nói (`mic_ended`, `audio_suspended`) và hộp "Bản ghi câu N có vấn đề".
- **Quyền mic trong cửa sổ `--app`** của Edge/Chrome (Windows 10 và 11) và trên macOS (hộp TCC lần đầu, Chrome/Edge/Safari): tìm chỗ bấm thật để viết lại lời ở NOI-6.
- **Giọng đọc:** Windows tiếng Việt không cài giọng tiếng Anh, macOS (Samantha/Alex), Chrome trên Windows với đoạn Directions dài (lỗi `onend` không bắn) để xem NOI-2 có làm mất đề Q8–10 không. Tải và dùng Kokoro (không tải được ở đây).
- **Whisper thật:** thời gian và RAM cho lần phân tích đầu (tải mô hình, nạp int8) trên máy yếu; mất mạng hẳn để xem lời "Máy chưa có mô hình…" hiện đúng; mạng chập chờn (NOI-5).
- **Khởi động bộ máy lần đầu** sau `Cai-dat-Noi-Viet.cmd` trên máy có Defender và ổ cứng chậm, xem có vượt 120 s không (NOI-8). Tên người dùng có dấu (V5) trong đường dẫn `.venv`.
- **Tải video lớn (1–4 GB):** thanh tiến độ XHR, huỷ giữa chừng, ổ đầy. Mã không kiểm chỗ trống trước khi ghi `.part`, và lỗi ENOSPC có thể chỉ hiện lỗi 500 chung: cần thử. Video có tiếng bíp thật để đánh mốc tự động.
- **NVDA** đọc phòng luyện (NOI-9), Tab/Enter qua màn bắt đầu → làm bài → tạm dừng → nộp.
- **Chấm qua Claude Code hoặc Claude Desktop MCP** (chưa cài ở đây): nút "Chép lời nhắn chấm bài", "Kiểm tra lại điểm", chấm tự động.
- **Gatekeeper và quyền micro của ứng dụng "Nhịp TOEIC"** trong ~/Applications (V6).

### Viết (Writing)

### 1. Bảng kịch bản

| Mã | Vai | Kết quả | Ghi chú | Cách chạy |
| --- | --- | --- | --- | --- |
| W1 | V2 Hùng | **Đạt**, có lỗi nhỏ | Đủ 8 câu: Directions → Câu 1–5 (qua lại bằng nút câu, giữ chữ) → hộp "Chuyển sang phần tiếp theo?" → Câu 6 tự hết giờ đúng 10 phút (10,02 s ở tốc độ ×60) → Câu 7 → Câu 8 (đếm "527 / 300+") → "Nộp bài" → trang xem lại, 8/8 câu, số đo từ/câu, từ cho sẵn. Thời lượng từng phần khớp ETS ở cả JS (`js/domain/sw.js:308-313`) và bộ máy (`exams/writing.py:45-51`). Chưa có Claude: khối chấm báo rõ "Claude Code chưa đăng nhập…", "Claude Desktop chưa kết nối toeic-speaking". Lỗi: VIET-7, VIET-8, VIET-10. | jsdom + máy chủ thật |
| W2 | V3 chị Mai | **Lỗi P1** (không mất chữ) | Chữ còn nguyên: bản nháp lưu vào trình duyệt mỗi lần gõ, `pagehide` gửi nốt câu 8 lên bộ máy; `beforeunload` có chặn; nút Thoát hỏi "Rời phòng luyện Writing?". Nhưng mở lại thì **không làm tiếp được**: phải bắt đầu lại từ Câu 1 với đồng hồ đầy, phiên cũ treo "Đang làm". VIET-1. | jsdom + máy chủ thật (chép localStorage sang cửa sổ mới để giả tải lại) |
| W3 | V4 thầy Tuấn | **Lỗi P2** | Tệp hỏng/sai loại đều báo tiếng Việt, kèm tên tệp, không tạo gì. .docx soạn kiểu tiếng Anh ("1. woman / bench") nhận đủ 8 câu, sẵn sàng ngay. .docx soạn kiểu Việt ("Câu 1: …", logo đầu trang): 10 ô từ trống, tranh lệch một bậc, câu 8 dính "Câu 8:". Dán ảnh (Ctrl+V) tạo được bản nháp; trang sửa không có chỗ thêm tranh. Sửa đề + Ctrl+S lưu được, rời trang khi chưa lưu có hỏi. VIET-2, VIET-3, VIET-4, VIET-9. | API + jsdom + hàm Python |
| W4 | V7 Khoa | **Lỗi P2** | Ô viết có nhãn ("Bài viết câu 1"), tự nhận tiêu điểm mỗi câu; màn Directions đặt tiêu điểm vào "Tiếp tục"; `/`, Ctrl/⌘K, Alt+M, số, Escape không cướp chữ (bảng lệnh và tra từ bị khoá trong phòng thi). Nhưng đồng hồ không đọc được, hết giờ chuyển phần không có lời báo, và từ ô viết phải Shift+Tab 11 lần mới tới "Câu tiếp". VIET-5, VIET-6. | jsdom + máy chủ thật (thứ tự Tab tính theo DOM; trình đọc màn hình thật chưa chạy) |

Test có sẵn vẫn đạt: `engine/.venv/bin/python -m pytest -q tests/test_writing_sessions.py tests/test_writing_import.py` → 17 passed.

### 2. Danh sách lỗi

Tổng: **P0: 0 · P1: 1 · P2: 5 · P3: 4**.

#### VIET-1. Tải lại hoặc đóng tab giữa bài thì không làm tiếp được: phải làm lại từ Câu 1, phiên cũ treo "Đang làm" — P1

- **Vai, kịch bản:** V3 (chị Mai, bị gọi giữa giờ), W2. Cũng ảnh hưởng V2 khi lỡ bấm F5.
- **Bước tái hiện:** Làm bài đề "Đề Writing số 1" → qua Câu 1–7 → đang viết Câu 8 (còn 29:53) → tải lại trang (hoặc đóng tab rồi mở lại) → vào lại đề.
- **Mong đợi:** Biết bài dở đang ở Câu 8, còn bao nhiêu phút; bấm "Làm tiếp" là về đúng Câu 8 trong cùng lượt làm. Không có phiên rỗng treo "Đang làm".
- **Thực tế:**
  - Màn bắt đầu y như lần đầu, chỉ thêm một ô "Khôi phục bản nháp cục bộ gần nhất (05:53 16/12/26)" (đánh dấu sẵn). Không nói bài dở đang ở câu nào.
  - Bấm Bắt đầu → lượt **mới** bắt đầu ở "Câu 1 / 8", đồng hồ 08:00 (cả bài 58 phút). Để quay lại Câu 8 phải đi Câu 5 → Hoàn thành & xác nhận → Directions → Câu 6 xác nhận → Câu 7 xác nhận → Directions, tức khoảng 9 lần bấm, và Câu 8 được đủ 30 phút mới.
  - Bộ máy giữ hai lượt chưa nộp: `20261216-055348-8e300f completed=false answered=5/8 ; 20261216-055336-24c21d completed=false answered=8/8`. Trong "Bài đã làm", lượt cũ hiện "Đang làm · Đã viết 8/8 câu", nút "Xem & chấm" (chưa nộp thì chưa chấm được), không có nút "Làm tiếp". Lần tải lại nào cũng thêm một lượt treo.
  - Ô "Khôi phục bản nháp" mặc định bật, nên lần "Làm bài" thi thật sau vẫn có sẵn chữ cũ nếu không để ý.
  - Chữ **không mất**: câu 8 trên bộ máy sau `pagehide` = "PART ONE … PART TWO typed in the last seconds before the phone rang."
- **Bằng chứng:** output `viet-w2.mjs`; `js/features/sw-writing-practice.js:823-861` (`beginExam` luôn `POST /writing/sessions` tạo lượt mới); `:462-525` (màn bắt đầu không có lối làm tiếp); `js/features/sw-writing-review.js:287-291` (bài chưa nộp chỉ có "Nộp bài với phần đã lưu"); `engine/src/toeic_grader/writing_sessions.py:96-130` (`save_answer` vẫn nhận lưu cho lượt chưa nộp, tức làm tiếp được về mặt bộ máy).
- **Cách xác nhận:** jsdom + máy chủ thật, giữ localStorage qua lần mở lại.
- **Đề xuất sửa:** Lưu kèm nháp `session_id`, câu đang làm và giờ còn lại của phần. Màn bắt đầu (và "Bài đã làm") hiện thẻ "Bài làm dở lúc 05:53: đang ở Câu 8, còn 29:53" với ba nút: **Làm tiếp** (dùng lại `session_id`, nhảy tới phần chứa câu đó), **Nộp phần đã làm**, **Làm lại từ đầu** (khi đó bỏ hoặc nộp lượt cũ, không để treo). Ô khôi phục nháp chỉ bật sẵn khi đi đường "Làm tiếp".

#### VIET-2. Thêm đề từ .docx soạn kiểu Việt: không nhận từ cho sẵn khi nhãn là "Câu 1:", "Q1.", "(1)"; câu 8 dính "Câu 8:" — P2

- **Vai, kịch bản:** V4 (thầy Tuấn), W3.
- **Bước tái hiện:** Tạo đề Writing từ `B-thay-tuan.docx` (dòng từ: `Câu 1: woman / bench`, `Q2. bus / wait`, `Câu 3 - box / carry`, `Câu 4. laptop / beside`, `Câu 5) umbrella / because`; câu 8: `Câu 8: Do you agree or disagree …?`).
- **Mong đợi:** Bản nháp có 5 cặp từ; câu 8 chỉ có câu hỏi tiếng Anh.
- **Thực tế:** Cả 5 câu `["",""]`, trang sửa báo "Câu 1: thiếu từ thứ nhất, thiếu từ thứ hai…" (thầy phải gõ lại 10 từ). Câu 8 = "Câu 8: Do you agree or disagree…" và được coi là hợp lệ, nên tiền tố tiếng Việt hiện trong đề tiếng Anh khi học sinh làm bài. Cùng nội dung nhưng ghi `1. woman / bench` (tệp `A-de-chuan.docx`) thì nhận đủ, `ok: true`.
- **Bằng chứng:** chạy `_WORDS` của bộ máy:
  `'1. woman / bench' -> ('woman','bench')`, `'Question 1: woman / bench' -> ok`, nhưng `'Q1. woman / bench' -> None`, `'Câu 1: woman / bench' -> None`, `'1 – woman / bench' -> None`, `'(1) woman / bench' -> None`, `'1. café / sit' -> None`.
  `engine/src/toeic_grader/exams/writing_import.py:228-232` (tiền tố chỉ nhận `question` + số 1–5 + `.):-`), `:288-293` (câu 8 lấy nguyên dòng dài nhất có "?", không bỏ nhãn "Câu 8:"). Không có tệp mẫu .docx nào (`docs/mau/` chỉ có `de-thi.csv`, `de-thi.xlsx`), `huong-dan.html:603` không nói định dạng nhận tự động.
- **Cách xác nhận:** API `POST /api/sw/writing/import` + `GET /api/sw/writing/draft`; hàm Python.
- **Đề xuất sửa:** Nhận tiền tố `(câu|q|question|bài)\s*\d` với các dấu `. : ) – — -` và `(1)`; cho chữ có dấu trong từ (`[^\W\d_]`); bỏ nhãn "Câu 8:", "Question 8:" khỏi câu hỏi. Thêm tệp mẫu "Mẫu đề Writing.docx" và một dòng "Định dạng tự nhận" cạnh ô thêm đề; thêm test cho các nhãn này.

#### VIET-3. Ảnh đầu trang (logo trường) làm lệch tranh Câu 1–5, tranh câu 5 bị bỏ, đề vẫn thành "Sẵn sàng" — P2

- **Vai, kịch bản:** V4, W3.
- **Bước tái hiện:** `B-thay-tuan.docx` có logo trường 40×40 px ở đầu, rồi 5 tranh, mỗi tranh liền trên dòng từ của nó. Tạo đề Writing.
- **Mong đợi:** Mỗi câu 1–5 lấy đúng tranh của mình; logo không thành tranh đề, hoặc có cảnh báo.
- **Thực tế:** Câu 1 = `sources/img-01.png` (105 byte, chính là logo), câu 2 = tranh của câu 1…, tranh câu 5 (`img-06.png`) không dùng. Kiểm tra đề chỉ báo thiếu từ, không báo tranh lạ; điền xong từ là đề "Sẵn sàng" với logo làm tranh câu 1. Muốn sửa phải mở hộp cắt tranh 5 lần.
- **Bằng chứng:** `ls …/b-thay-tuan/sources/`: `img-01.png 105` byte, `img-02..06` 3,4–5,9 KB; `writing_import.py:245` (`pictures = [...][:5]`, lấy 5 ảnh đầu bất kể vị trí); `exams/writing.py:96-104` (`validate_writing` chỉ kiểm tệp có tồn tại).
- **Cách xác nhận:** API + xem tệp trong thư mục dữ liệu tạm.
- **Đề xuất sửa:** Ghép tranh với dòng "từ / từ" gần nhất (ảnh ngay trước hoặc sau dòng đó); bỏ ảnh quá nhỏ (dưới khoảng 100 px) hoặc nằm trước dấu hiệu câu 1; trang sửa cảnh báo "Tranh câu 1 nhỏ bất thường (40×40)" và "hai câu dùng cùng một tranh".

#### VIET-4. Trang "Xem & sửa đề" không có cách thêm hoặc dán tranh cho câu thiếu tranh — P2

- **Vai, kịch bản:** V4, W3 (thêm đề từ ảnh dán, hoặc .docx không có ảnh).
- **Bước tái hiện:** Dán một ảnh chụp đề (Ctrl+V) ở trang Nói & Viết → "Tạo đề Writing" → trang sửa. Câu 2–5 "Chưa có tranh".
- **Mong đợi:** Ở từng câu 1–5 có nút "Chọn ảnh / Dán ảnh" để thêm tranh ngay tại chỗ.
- **Thực tế:** Trang sửa có 0 ô chọn tệp; chỉ chọn được trong các ảnh của lần nhập đầu (ở đây 1 ảnh). Chữ hướng dẫn: "Tài liệu gốc không có ảnh. Hãy thêm lại đề kèm ảnh chụp trang đề." Thêm lại đề tạo một đề **mới**, mất hết phần đã gõ (từ, email, câu 8) ở đề cũ, và đề cũ vẫn nằm trong thư viện với trạng thái "Chưa đủ 8 câu".
- **Bằng chứng:** output `viet-w3.mjs`: `edit: số input file trên trang sửa = 0 | nút chọn ảnh nguồn = 1`; `js/features/sw-writing-edit.js:311-321`. API nhận ảnh đã có sẵn: `PUT /writing/draft/picture` (`engine/src/toeic_grader/web/api.py:1332-1344`), nhưng chỉ hộp cắt tranh dùng.
- **Cách xác nhận:** jsdom + máy chủ thật.
- **Đề xuất sửa:** Thêm nút "Chọn ảnh…" và nhận Ctrl/⌘+V ở panel câu 1–5. Giao diện vẽ ảnh lên canvas ra PNG rồi `PUT /writing/draft/picture` (đã có), hoặc thêm API nối ảnh vào `sources/` để dùng chung với hộp cắt.

#### VIET-5. Đồng hồ không đọc được bằng trình đọc màn hình; hết giờ tự chuyển phần không có lời báo — P2

- **Vai, kịch bản:** V7 (Khoa, NVDA), W4. Người nhìn cũng chỉ thấy câu kế hiện ra, không có dòng "Hết giờ".
- **Bước tái hiện:** Làm bài, ở Câu 1–5 cho hết giờ (hoặc Câu 6 hết 10 phút).
- **Mong đợi:** Nghe được giờ còn lại khi cần, có báo "còn 5 phút", "còn 1 phút", và "Hết giờ Câu 6, đã sang Câu 7".
- **Thực tế:** Đồng hồ là `<span class="sw-clock__time" data-sw-wr-timer>08:00</span>`: không `role="timer"`, không `aria-live`, không nút đọc giờ. Lúc dưới 60 giây chỉ đổi màu (`is-low`). Theo dõi mọi vùng live (`role=status/alert`, `aria-live`) trong lúc hết giờ Câu 1–5 chuyển sang Directions: **không có câu nào**. Hết giờ Câu 6 → Câu 7: ô ghi chú vẫn ẩn, tiêu điểm nhảy vào ô viết mới. Chip đếm từ không gắn với ô viết (`aria-describedby = null`).
- **Bằng chứng:** output `viet-w4.mjs` (`vung live da doc trong luc do: []`), `viet-w1.mjs` (`Q6 timed out -> Q7 … note= | live note hidden? true`); `js/features/sw-writing-practice.js:176-179, 427-459, 813-820`.
- **Cách xác nhận:** jsdom + máy chủ thật (quan sát DOM). Cần nghe lại bằng NVDA/VoiceOver thật.
- **Đề xuất sửa:** Một vùng `aria-live="polite"` riêng báo mốc 5 phút, 1 phút và "Hết giờ Câu N"; một phím (ví dụ Alt+T) đọc giờ còn lại; `aria-describedby` của ô viết trỏ tới chip đếm từ.

#### VIET-6. Chỉ dùng bàn phím: không có phím chuyển câu/nộp, phải Shift+Tab 11 lần từ ô viết tới "Câu tiếp" — P2

- **Vai, kịch bản:** V7, W4.
- **Bước tái hiện:** Đang gõ ở Câu 1 → muốn sang Câu 2.
- **Mong đợi:** Có phím tắt (có ghi chú) hoặc nút điều hướng ngay sau ô viết.
- **Thực tế:** Nút "Câu trước / Câu tiếp / Hoàn thành" nằm ở thanh trên, **trước** ô viết trong thứ tự Tab. Giữa chúng là 5 nút "Câu 1…Câu 5" và 5 nút Copy/Cut/Paste/Undo/Redo: từ ô viết phải Shift+Tab 11 lần (Câu 6–8: 6 lần). Tab xuôi thì ra khỏi trang. Không có phím tắt nào (đã thử `/`, Ctrl/⌘K, Alt+M, số, n: không phím nào chuyển câu). Hộp "Nộp bài Writing?" đặt sẵn tiêu điểm vào nút **Nộp bài** (`js/core/ui.js:235`, `danger:false`), nên một lần Enter vội là nộp, không sửa được nữa.
- **Bằng chứng:** output `viet-w4.mjs`: `textarea idx 24 , Cau tiep idx 13 -> Shift+Tab x 11 ; giua: Câu 1 | … | Câu 5 | Copy | Cut | Paste | Undo | Redo`; `js/features/sw-writing-practice.js:600-611, 616-649, 781-786`. (Điều hướng ứng dụng bị CSS `.is-focus` ẩn trong phòng thi, nên không tính.)
- **Cách xác nhận:** jsdom + máy chủ thật (thứ tự Tab tính theo DOM).
- **Đề xuất sửa:** Phím Alt+→ / Alt+← (sang câu) và Alt+Enter (Hoàn thành), ghi chú bên nút. Chế độ Thi thật chỉ chặn Ctrl/⌘+chữ nên Alt dùng được. Hoặc thêm nút "Câu tiếp" ngay sau ô viết. Hộp Nộp bài đặt tiêu điểm vào "Ở lại làm tiếp".

#### VIET-7. "Luyện lại câu chưa tốt" bỏ qua số đo khách quan khi chưa chấm AI — P3

- **Vai, kịch bản:** V2 (không có Claude), W1 → "làm lại đúng phần yếu".
- **Thực tế:** Trang xem lại đã tự đo "Thiếu 'bench'", "Viết 2 câu (đề yêu cầu 1 câu)", "Bài luận 180/300 từ". Nhưng `weakQuestions` chỉ coi là câu yếu khi tự rà, có điểm AI, hoặc câu bỏ trống. Chưa tự rà, chưa có Claude thì nút "Luyện lại N câu chưa tốt" bị ẩn dù có câu thiếu từ cho sẵn.
- **Bằng chứng:** `js/domain/sw-guide.js:393-423`; số đo ở `engine/src/toeic_grader/exams/writing.py:248-264`.
- **Cách xác nhận:** chỉ đọc mã.
- **Đề xuất sửa:** Với Writing, coi câu là yếu khi `given_words` thiếu, `one_sentence` sai, hoặc `meets_min_words` sai.

#### VIET-8. Chữ hướng dẫn lệch với nút, phím và hệ điều hành — P3

- **Vai, kịch bản:** V2, V3, V6 (Mac), V7; W1, W3.
- **Thực tế:**
  - Màn bắt đầu ghi "Câu 1–5 qua lại tự do bằng **Back / Next**" nhưng nút là "Câu trước / Câu tiếp" (`sw-writing-practice.js:488` so với `:783-786`).
  - "Chế độ Thi thật (tắt Ctrl+C/V/Z…)" nhưng mã chặn **mọi** Ctrl/⌘ + một chữ: Ctrl+A (chọn hết), Ctrl+F… (`:510` so với `:716-721`; W4: Ctrl+A `prevented=true`).
  - Trên Mac vẫn ghi "dán ảnh bằng Ctrl V" (`sw-library.js:396-400`, `huong-dan.html:603`).
  - Trên Mac khối chấm báo "Claude Code chưa đăng nhập. **Mở PowerShell**, gõ claude…" (`engine/src/toeic_grader/grading/claude_code.py:124`).
- **Cách xác nhận:** jsdom (chữ hiển thị) + đọc mã.
- **Đề xuất sửa:** Thống nhất "Câu trước / Câu tiếp"; ghi "tắt phím tắt Ctrl/⌘ (sao chép, dán, hoàn tác, chọn hết)"; hiện ⌘ trên Mac; bộ máy ghi "Terminal" trên macOS.

#### VIET-9. Báo lỗi tệp khi thêm đề còn thiếu cách xử lý — P3

- **Vai, kịch bản:** V4, W3.
- **Thực tế** (từng tệp qua API, và chọn qua giao diện):
  - `C4-word-cu.doc` (Word cũ): giao diện "Bỏ qua C4-word-cu.doc: chỉ nhận .docx, .pdf hoặc ảnh." Không nói cách xử lý: "Mở bằng Word → Lưu thành .docx".
  - `C6-trong.docx` (rỗng): "Không đọc được chữ hay ảnh nào trong file" không có tên tệp.
  - Gửi một ảnh tốt cùng một .docx hỏng thì cả lượt bị từ chối, chỉ nêu tệp hỏng (tệp vẫn nằm trong danh sách để bỏ rồi gửi lại, ổn). Nên nói rõ "chưa tệp nào được nhập".
  - Ảnh cụt (tải về dở, đầu tệp vẫn đúng PNG) được nhận làm tranh: bộ máy chỉ xem vài byte đầu (`writing_import.py:43-53`, `read_blocks` → `anh.jpg OK`), không giải mã thử.
  - Các tệp khác báo tốt: `C1-hong.docx: File Word hỏng hoặc không phải .docx`, `C3…: Không phải file .docx (thiếu word/document.xml)`, `C5-anh-hong.png: ảnh hỏng…`, `.xlsx`: "chỉ nhận…", PDF hỏng: "File PDF hỏng, không đọc được".
- **Cách xác nhận:** API + jsdom + hàm Python.
- **Đề xuất sửa:** Thêm cách xử lý cho .doc; kèm tên tệp ở mọi lỗi; giải mã thử ảnh bằng `read_rgb` (PyAV, đã có) khi nhập.

#### VIET-10. Chưa có Claude thì khối chấm không chỉ sang "Tự rà rubric (không cần AI)" — P3

- **Vai, kịch bản:** V2, W1.
- **Thực tế:** Sau khi nộp, khối "Chưa chấm điểm rubric" chỉ có ba cách đều cần Claude (Claude Code, MCP, API). Cách tự chấm không cần AI nằm trong từng câu (đang đóng) bên dưới; khối chấm không nhắc tới.
- **Bằng chứng:** `js/features/sw-grade.js:60-105, 185-195`; output `viet-w1.mjs` (REVIEW).
- **Cách xác nhận:** jsdom + máy chủ thật.
- **Đề xuất sửa:** Khi không có cách chấm nào sẵn sàng, thêm dòng "Chưa có Claude? Mở từng câu bên dưới → Tự rà rubric ETS (không cần AI)" kèm nút mở câu đầu tiên.

### 3. "Thêm đề Writing khó hiểu": chỗ khó cụ thể và luồng đề xuất

Đi theo từng bước của thầy Tuấn (V4):

1. **Tìm chỗ thêm.** "Thêm đề Writing" nằm ở Nói & Viết → Thư viện, cạnh "Thêm đề video Speaking". Còn đề Nghe–Đọc thêm ở Bài tập/Luyện đề, nên có hai nơi "thêm đề" khác nhau.
2. **Soạn tệp.** Không có tệp mẫu, hướng dẫn không nói bộ máy tự nhận gì ("1. từ / từ", "From:/Subject:/Sent:", "Directions:"). Thầy soạn "Câu 1: …" theo thói quen thì mất hết từ (VIET-2); thêm logo thì lệch tranh (VIET-3).
3. **Sau khi tạo.** Ứng dụng nhảy thẳng sang trang sửa, nhưng không tóm tắt nhận được gì ("5 tranh, 0/5 cặp từ, 2 email, câu 8"). Chỉ có danh sách "thiếu…".
4. **Hoàn thiện.** Câu thiếu tranh không thêm được tại chỗ (VIET-4). "Nhờ Claude điền giúp" cần MCP nhưng trang không cho biết Claude Desktop đã kết nối chưa (khối chấm thì có báo).

Luồng tốt hơn: (a) nút "Tải tệp mẫu .docx" và một dòng định dạng ngay trong ô thêm đề; (b) sau khi nhập, hiện thẻ "Đã nhận" (từng câu ✓/✗, tranh thu nhỏ theo câu) với nút "Sửa câu còn thiếu"; (c) mỗi câu 1–5 có "Chọn ảnh / Dán ảnh / Cắt từ trang gốc"; (d) trạng thái kết nối Claude cạnh nút "Chép lời nhắn".

### 4. Chưa chạy được ở đây, nên chạy tay trên máy thật (Windows 10/11 và macOS)

- **Hộp hỏi khi rời trang:** trong phòng luyện và trang sửa đề, `beforeunload` chỉ gọi `preventDefault()`, không đặt `returnValue` (trang thư viện thì có, `sw-library.js:82`). Cần thử F5, ⌘R và đóng tab giữa Câu 8 trên Edge/Chrome (Windows 10 chưa cập nhật) và Safari (macOS): có hiện hộp hỏi không, chữ còn không.
- **Tab nền và máy ngủ:** chị Mai chuyển tab hơn 5 phút (Chrome giãn `setInterval` xuống mỗi phút), gập MacBook giữa Câu 8: đồng hồ, tự hết giờ và tự lưu chạy ra sao.
- **Trình đọc màn hình:** NVDA + Edge, VoiceOver + Safari: thứ tự Tab, tiêu điểm sau khi đóng hộp xác nhận, việc đọc "Câu 1 ✓", "08:00".
- **Bố cục:** khung chia đôi của Câu 8 (`sw-wr-layout--split`) ở 1366×768 và 1440×900; thanh công cụ; hộp cắt tranh kéo bằng chuột hoặc trackpad (jsdom không có canvas).
- **Dán ảnh:** Ctrl+V từ Snipping Tool (Windows), ⌘V sau ⌘⌃⇧4 (macOS, Safari có đưa `clipboardData.files` không); kéo thả từ Finder/Explorer.
- **.docx thật:** Word 365, Word for Mac, Google Docs, LibreOffice (ảnh nổi `wp:anchor`, bảng 2 cột tranh–từ, ảnh EMF); PDF xuất từ Word; PDF scan.
- **Chấm thật:** qua Claude Code tự động và MCP `toeic-speaking` trên Claude Desktop (Windows, macOS), xem điểm 0–200 và tô lỗi trên bài.
- **Gõ tiếng Việt:** Unikey/EVKey và Telex của macOS trong ô viết khi bật Thi thật (Ctrl/⌘ bị chặn), và đổi bộ gõ bằng Ctrl+Shift.

### 5. Ghi chú về dữ liệu thử

- Tệp tự dựng: `/tmp/viet/scripts/mkfiles.py` → `/tmp/viet/files/{A-de-chuan.docx, B-thay-tuan.docx, C1…C7, D-anh-dan.png}`.
- Không sửa mã ứng dụng, không commit. Mỗi lần chạy, harness để lại một thư mục dữ liệu tạm `/tmp/nhip-data-*`.

### Từ vựng, thêm sách

### 1. Bảng kịch bản

| Mã | Vai | Kết quả | Ghi chú, cách chạy |
| --- | --- | --- | --- |
| T1 | V1 Lan | **Đạt, có lưu ý** (TV-7, TV-9, TV-11) | jsdom + máy chủ thật. Sổ trống có nút "Bộ từ gốc TOEIC (400 từ)". Nhập Stage 01 báo "Đã thêm 40 từ · 21 có IPA · 11 có ví dụ". Ôn tập có 15 thẻ mới (giới hạn 15/ngày), ~2 phút. Ôn 10 thẻ bằng R, Space, 1/2 đều chạy; thẻ "Quên" quay lại sau vài thẻ. |
| Phát âm khi không có Kokoro | V1 | **Đạt một phần** (TV-7) | jsdom + engine thật (`/api/sw/tts/status` = `missing`). Có giọng Anh (Zira) thì rơi về giọng trình duyệt ngay (~6 ms), và Cài đặt nói rõ "Đang rơi về giọng Windows cũ… tải Kokoro". Máy chỉ có giọng Việt thì vẫn báo thành công, không nhắc gì. Lỗi cũ `TA.speech.speak` **đã hết**: `grep -rn "TA\.speech\.speak\b" js` không còn kết quả; `visual-dict.js:716-723` gọi `TA.ui.speak`. |
| T2 | V3 chị Mai | **Đạt** (TV-10) | jsdom. 80 thẻ đến hạn, hiện "~12 phút" và "Nhịp nhanh 5 phút (15 thẻ)". Ôn 6 thẻ rồi đóng tab: mở lại còn 74 thẻ, 6 lượt đã lưu. Esc giữa lượt vẫn lưu, có nút "Ôn tiếp (71 thẻ)". |
| T3 | V4 thầy Tuấn | **Lỗi** (TV-1 P1, TV-12) | jsdom, tệp chọn qua ô Chọn tệp. CSV UTF-8 có BOM, dấu `;`, CRLF, ô có dấu `;`/`,` trong ngoặc kép: nhận đúng tiêu đề "Từ;Nghĩa;Ví dụ", báo trước "8 từ hợp lệ (5 từ mới, 3 từ trùng: bỏ qua) · 1 từ chưa có nghĩa". Nhập lại cùng tệp không nhập đôi. CSV mã ANSI (Excel "CSV (Comma delimited)" trên Windows tiếng Việt) thì lưu chữ hỏng. |
| T4 | V4 | **Lỗi** (TV-2, TV-3, TV-4, TV-5, TV-6) | jsdom + `POST /api/visual-dict/import` thật, chọn tệp qua nút "Nhập gói sách…". Gói hỏng không ghi gì. Gói tốt nhập được. Gói thứ hai thay hẳn sách cũ (bản cũ giữ ở `tai-lieu/visual-toeic.cu-…`). Tiến độ thẻ không mất (`kettle reps=1` còn nguyên). |
| T5 | V7 Khoa | **Đạt trong jsdom**; cần NVDA thật (TV-8) | Tiêu điểm: nút "Bắt đầu ôn" → nút "Hiện đáp án" (data-autofocus); sau khi lật thì về `#app-main`, không rơi về `<body>`. Lật thẻ thì đọc "từ: nghĩa" qua vùng thông báo. Phím có ghi chú `<kbd>` (Space, 1, 2, R, Shift R). a11yScan: 0 lỗi. |
| T6 | V5 Minh | **Đạt trong jsdom** | `navigator.onLine=false`, chặn mọi địa chỉ ngoài 127.0.0.1: trang mở trong 0,3 s với sách 4 760 từ, 280 trang. Tìm không dấu "duong pho 150" ra 17 kết quả. Không có yêu cầu nào ra ngoài. Nút Merriam-Webster có ghi "cần mạng". Chưa đo được máy chậm thật và ảnh webp thật. |

### 2. Lỗi

#### TV-1. CSV từ Excel tiếng Việt (mã ANSI Windows-1258) bị lưu thành chữ hỏng "����", không cảnh báo — P1
- **Vai, kịch bản:** V4, T3.
- **Bước:** Sổ từ vựng → "Nhập nhiều từ / CSV" → tab "CSV / TSV / Anki" → chọn tệp CSV mà Excel trên Windows tiếng Việt lưu bằng mục "CSV (Comma delimited)". Mục này ghi bằng bảng mã ANSI của máy (1258), không phải UTF-8. Tệp thử là `road;đường`, `required;bắt buộc` ở mã 1258, bytes tự dựng; `TextDecoder('windows-1258')` giải lại đúng.
- **Mong đợi:** Nhận ra bảng mã, hoặc báo "tệp không phải UTF-8, hãy lưu lại bằng CSV UTF-8" trước khi ghi.
- **Thực tế:** Phần xem trước hiện `road����ng`, `requiredb��t bu��c`. Dòng tóm tắt vẫn ghi "3 từ hợp lệ (3 từ mới)", lưu xong báo "Đã thêm 3 từ", và nghĩa lưu vào sổ là `"����ng"`, `"b��t bu��c"`. Nếu tiêu đề cột có dấu ("Từ;Nghĩa") thì tiêu đề cũng hỏng, nên ánh xạ cột chỉ còn là đoán.
- **Bằng chứng:** `js/core/utils.js:174-180` (`readFileAsText`) gọi `r.readAsText(file)` không truyền bảng mã (mặc định UTF-8). `js/features/shared/forms.js` `loadCsvFile`, `renderCsvPreview` không kiểm tra U+FFFD. Output `tuvung-t3.mjs` mục 3).
- **Cách xác nhận:** jsdom + máy chủ thật (FileReader của jsdom giải UTF-8 như trình duyệt). Nên thử lại bằng một tệp Excel thật trên Windows.
- **Đề xuất:** Khi văn bản giải ra có U+FFFD, đọc lại bằng `TextDecoder('windows-1258')`, rồi `windows-1252` nếu cần, và ghi "Đã đọc theo mã Windows (tiếng Việt)". Nếu vẫn còn ký tự hỏng thì khoá nút "Thêm vào sổ" và chỉ cách: "Excel → Lưu thành → CSV UTF-8".

#### TV-2. "Thêm sách" thực chất là "thay sách": nhập gói thứ hai làm sách đầu biến khỏi ứng dụng, không có nút khôi phục — P1
- **Vai, kịch bản:** V4, T4.
- **Bước:** Từ điển Hình ảnh → "Nhập gói sách…" → gói A (sách tự soạn, 2 chủ đề) → thêm 1 từ vào sổ và ôn 1 lần → "Nhập gói sách…" → gói B (sách khác).
- **Mong đợi:** Thầy muốn **thêm** một sách bên cạnh sách đang có, hoặc ít ra được chọn giữa "thêm bên cạnh" và "thay".
- **Thực tế:** Hộp xác nhận "Thay dữ liệu sách hiện có?" chỉ cho thay. Sau khi nhập, danh sách Stage chỉ còn sách B, và các bộ "Bộ từ theo sách của bạn" của sách A cũng mất. Sách A chỉ còn ở thư mục ẩn `tai-lieu/visual-toeic.cu-20261216-055541`: trong ứng dụng không có nút xem hay khôi phục, muốn lấy lại phải tự đổi tên thư mục. Hướng dẫn (`huong-dan.html`) xác nhận đây là cách làm có chủ ý: "một gói chứa cả hai sách". Nghĩa là muốn có hai sách thì phải dựng lại một gói gộp bằng dòng lệnh. Thẻ đã ôn vẫn còn (`kettle reps=1`), nhưng tranh minh hoạ ở mặt sau thẻ biến mất theo sách.
- **Bằng chứng:** `tools/lib/visual-dict-pack.mjs` `installPackage` (đổi chỗ cả thư mục `tai-lieu/visual-toeic`, bản cũ thành `.cu-<ngày-giờ>`). `js/features/visual-dict.js:185-192` (nội dung hộp xác nhận). `importControls` (`visual-dict.js:218-224`) dùng cùng nhãn "Nhập gói sách…" cho cả lần đầu lẫn lần thay. Output `tuvung-t4.mjs`: sau gói B, Stage hiện "tuan · Chủ đề 1…" và `tai-lieu` có `[visual-toeic, visual-toeic.cu-…]`.
- **Cách xác nhận:** jsdom + máy chủ thật (đi qua đúng nút giao diện).
- **Đề xuất:** Mỗi sách để một thư mục riêng (`tai-lieu/sach/<id>/`) và một danh mục gộp lúc nạp. Khi gói mới có `source` hay `book` khác sách đang có thì mặc định "Thêm bên cạnh", chỉ "Thay" khi trùng sách. Thêm danh sách "Sách trên máy" có nút Gỡ và Khôi phục bản cũ.

#### TV-3. Hộp "Thay dữ liệu sách" hỏi trước khi kiểm gói và không nói gói mới chứa gì, sẽ thay sách nào — P2
- **Vai, kịch bản:** V4, T4 ("Báo rõ gói hợp lệ chưa, sẽ thay gì").
- **Bước:** Đã có sách → "Nhập gói sách…" → chọn bất kỳ tệp .zip nào, kể cả tệp hỏng.
- **Thực tế:** Hộp xác nhận hiện ngay sau khi chọn tệp, trước khi gửi và kiểm. Nội dung chỉ chung chung: "Dữ liệu Từ điển Hình ảnh đang dùng sẽ được thay bằng gói bạn chọn…". Không có tên sách cũ, tên sách mới, số từ, số chủ đề hay số ảnh thiếu. Với tệp hỏng, thầy bấm "Thay bằng gói này" rồi mới thấy lỗi. Toast thành công cũng chỉ có "Đã nhập 4 từ, 3 ảnh." (`missing` máy chủ trả về không được hiện).
- **Bằng chứng:** `js/features/visual-dict.js:179-207` (`confirm` đứng trước `uploadPackage`). Máy chủ chỉ có một lệnh nhập-và-ghi (`tools/server.mjs` `apiVisualDictImport`), không có bước kiểm thử không ghi.
- **Cách xác nhận:** chỉ đọc mã cho thứ tự hỏi/kiểm; jsdom cho nội dung hộp thoại.
- **Đề xuất:** Thêm `POST /api/visual-dict/import?dry=1` dùng `validatePackage` (không ghi) để trả `source`, số Stage, số từ, số ảnh, số ảnh thiếu. Hộp xác nhận hiện "Sách hiện có: X (n từ) → Gói mới: Y (m từ, k ảnh thiếu)". Gói hỏng thì báo lỗi ngay, không hỏi "Thay".

#### TV-4. Giáo viên không có đường nào tự "thêm sách" mà không dùng dòng lệnh; lối vào khó thấy, chữ khó hiểu — P1
- **Vai, kịch bản:** V4, T4. Đây là điều Manh phàn nàn "thêm sách khó hiểu". Dưới đây là đường đi của một giáo viên không đọc tài liệu kỹ thuật:
  1. **Tìm chỗ thêm sách.** Sổ từ vựng có ba nút "Bộ từ gốc TOEIC (400 từ)", "Nhập nhiều từ / CSV", "Thêm từ", không nút nào có chữ "sách". Phải tự đoán tab phụ "Từ điển Hình ảnh", hoặc mở "Bộ từ gốc…" rồi đọc mục "Bộ từ theo sách của bạn" có liên kết "Mở Từ điển Hình ảnh". Bảng lệnh (Ctrl K) cũng không có mục "Thêm sách".
  2. **Trang trống.** Đầu trang ghi "Giữ nguyên tranh minh hoạ của *4800 Visual TOEIC Words* (Việt hoá tiếng Hàn theo ngữ cảnh)": thầy không hiểu "Việt hoá tiếng Hàn" liên quan gì đến sách của mình. Nút "Nhập gói sách…" không giải thích "gói sách" là gì, lấy ở đâu.
  3. **Thầy chỉ có PDF.** Ô chọn tệp chỉ nhận `.zip`, nên tệp PDF không hiện ra để chọn và cũng không có lời báo nào.
  4. **Mở mục thu gọn "Tự dựng từ PDF (dành cho người dùng dòng lệnh)".** Mục này bảo mở "terminal (PowerShell)" và chạy `node tools/visual-dict.mjs build "Đường\dẫn\4800 VISUAL TOEIC WORDS.pdf"`. Lệnh chỉ dành cho đúng cuốn 4800, cần Python có pypdf, pillow, numpy (`engine/.venv` hoặc `uv`), và đường dẫn kiểu Windows (trên Mac cũng ghi "PowerShell").
  5. **Muốn dựng sách khác.** Phải đọc `tools/visual-dict/README.md` (script Python dò ô, JSON từng unit, "giao agent", `merge.py`, `fit_meaning.py`…). Định dạng gói và `catalog.js` chỉ được mô tả ở đầu `tools/lib/visual-dict-pack.mjs` và trong test. Người kiểm phải đọc ba tệp mã này mới dựng được gói 4 từ.
  6. **Chữ không hiểu được:** "gói sách", "Stage", "Unit", "FSRS" ("Thêm vào FSRS", "Đã có trong sổ FSRS"), "Bản Việt hoá / Bản gốc", "Tấm lọc đỏ", "tai-lieu/visual-toeic/", "(0 tr.)" ở ô chọn Stage (đếm trang đã Việt hoá, nên sách chỉ có danh sách từ luôn hiện "0 tr."), "catalog.js", "nhip-goi-sach.json" (trong thông báo lỗi, xem TV-6).
- **Mong đợi (vai V4):** "Thêm sách… mà không cần đọc tài liệu kỹ thuật; báo lỗi rõ khi tệp sai".
- **Thực tế:** Chỉ làm được khi đã có sẵn tệp .zip do người khác dựng bằng dòng lệnh.
- **Bằng chứng:** `js/features/visual-dict.js:225-248` (`unavailableView`), `:352-358` (`ledeOf`), `:218-224` (`importControls`); `js/features/vocab.js:53-57`; `js/features/shared/forms.js` (`renderBook`, câu "tai-lieu/visual-toeic/"). Output `tuvung-t4.mjs` "VD trống: …".
- **Cách xác nhận:** jsdom (chữ hiển thị) + chỉ đọc mã (yêu cầu dòng lệnh).
- **Đề xuất luồng tốt hơn:**
  1. Thêm nút **"Thêm sách…"** ở Sổ từ vựng, Từ điển Hình ảnh và bảng lệnh. Trang trống ghi một câu: "Sách là một tệp .zip (gói sách) do người dựng sách gửi cho bạn. Bạn chỉ có PDF? Xem cách tạo gói."
  2. Chọn tệp → **kiểm, chưa ghi** → thẻ xem trước: tên sách, số chủ đề, số từ, 3 từ mẫu kèm ảnh, số ảnh thiếu. Kèm hai lựa chọn "Thêm bên cạnh" hoặc "Thay sách X", và dòng "thẻ đã ôn giữ nguyên" (xem TV-2, TV-3).
  3. Cho người không dùng dòng lệnh, dựng "sách đơn giản" từ **CSV + thư mục ảnh**: các cột từ, nghĩa, IPA, ví dụ, chủ đề, tên tệp ảnh. Dùng lại bảng ánh xạ cột của "Nhập nhiều từ / CSV", để máy chủ tự dựng `catalog.js` và gói. Không cần trang sách, không cần Python.
  4. Đổi chữ: "Stage" thành "Phần/Chủ đề", "Thêm vào FSRS" thành "Thêm vào sổ ôn", bỏ đường dẫn thư mục khỏi giao diện, câu giới thiệu theo tên sách thật (`catalog.source`).

#### TV-5. Sách tự dựng bị gắn nhãn "4800 Visual TOEIC" (hoặc nhãn thô); mặt sau thẻ ghi cứng "4800 Visual TOEIC · Unit" cho mọi sách — P2
- **Vai, kịch bản:** V4, T4.
- **Bước:** Nhập gói A (`catalog.source = "Sách thử của thầy Tuấn"`, Stage không có trường `book`) → thêm từ "kettle" vào sổ. Sau đó nhập gói B (Stage có `book: "tuan"`).
- **Thực tế:**
  - Với gói A, câu giới thiệu là "tranh minh hoạ của 4800 Visual TOEIC Words (Việt hoá tiếng Hàn…)", thẻ mang tag `4800-toeic` và ghi chú "4800 Visual TOEIC · Unit 001 (Nhà bếp)".
  - Với gói B, nhãn Stage là chữ thô "tuan · Chủ đề 1: Nhà bếp", câu giới thiệu bị cụt thành "Giữ nguyên · nối trực tiếp vào FSRS.", tag là `sach-tuan`.
  - `catalog.source` không được dùng ở đâu cả.
  - `js/features/shared/views.js:128-131` (`cardImage`) ghi cứng alt "Minh hoạ 4800 Visual TOEIC" và chú thích "4800 Visual TOEIC · Unit …" cho mọi tranh tìm theo từ, kể cả tranh của sách Oxford (sách này dùng "Chủ đề").
- **Bằng chứng:** `js/domain/visual-dict.js` `BOOKS`, `bookOf` (thiếu `book` thì mặc định 4800, id lạ thì title = id). `js/features/visual-dict.js` `ledeOf`. `views.js:130`. Output `tuvung-t4.mjs`.
- **Cách xác nhận:** jsdom + máy chủ thật; riêng `views.js:130` là chỉ đọc mã.
- **Đề xuất:** Sách không có trong `BOOKS` thì lấy tên từ `catalog.source` hoặc từ tiêu đề trong manifest. `ledeOf` cần có câu cho sách lạ. `cardImage` nên dùng `TA.visualDict.sourceLine(vd)` và `bookOf(vd).fullTitle`.

#### TV-6. Thông báo lỗi gói sách là chữ kỹ thuật và lặp chữ — P2
- **Vai, kịch bản:** V4, T4 (gói hỏng).
- **Thực tế (toast nguyên văn):**
  - "Không nhập được gói sách: gói sách không dùng được: không phải tệp ZIP (không thấy thư mục trung tâm)"
  - "…: đây không phải gói sách của Nhịp (thiếu nhip-goi-sach.json)"
  - "…: catalog.js: version phải là 1"

  "Gói sách" lặp hai lần. "Thư mục trung tâm" (central directory), "nhip-goi-sach.json" và "catalog.js: version" đều vô nghĩa với giáo viên, và không câu nào nói phải làm gì tiếp. Điểm tốt: gói hỏng không ghi gì (`tai-lieu` vẫn chỉ có `README.md`).
- **Bằng chứng:** `tools/server.mjs` `apiVisualDictImport` (tiền tố "gói sách không dùng được: ") cộng `visual-dict.js:209` (tiền tố "Không nhập được gói sách: "); các câu trong `tools/lib/visual-dict-pack.mjs` (`validatePackage`, `checkCatalog`, `readZip`).
- **Cách xác nhận:** jsdom + máy chủ thật.
- **Đề xuất:** Chuyển lỗi về ba câu thường, mỗi câu kèm việc cần làm:
  - "Tệp này không phải tệp .zip hoặc bị hỏng khi chép, hãy chép lại."
  - "Tệp .zip này không phải gói sách của Nhịp (gói sách được tạo bằng …)."
  - "Gói sách được tạo bằng phiên bản Nhịp khác, hãy cập nhật Nhịp."

  Chi tiết kỹ thuật để trong mục "Chi tiết" thu gọn.

#### TV-7. Không có Kokoro và máy không có giọng tiếng Anh: bấm nghe vẫn "thành công", không nhắc gì (có thể bị đọc bằng giọng Việt hoặc im) — P2
- **Vai, kịch bản:** V1, T1 (Windows cài tiếng Việt, chỉ có giọng "Microsoft An").
- **Bước:** `speechSynthesis.getVoices()` chỉ trả giọng `vi-VN`, Kokoro chưa tải → `TA.ui.speak('accommodation')` (cùng đường với nút loa và phím R).
- **Mong đợi:** Rơi về giọng trình duyệt nếu có giọng Anh. Nếu không có giọng Anh thì báo một lần: "Máy chưa có giọng đọc tiếng Anh: tải giọng Kokoro (Cài đặt → Phát âm) hoặc cài giọng Anh trong Windows".
- **Thực tế:** Kết quả trả về là `{"ok":true,"source":"tts","note":"","voice":""}` và không có toast nào. Câu đọc được gửi với `lang=en-US` nhưng không chọn giọng, nên trình duyệt dùng giọng mặc định. Trên máy chỉ có giọng Việt, nhiều khả năng từ tiếng Anh bị đọc bằng giọng Việt hoặc không phát ra tiếng (cần máy thật). Trường hợp có giọng Anh (Zira) thì rơi về đúng và Cài đặt có lời giải thích rõ: đạt.
- **Bằng chứng:** `js/core/speech.js` `pickVoice` (không có giọng Anh thì trả `voice: null, fallback: false`). `say()` chỉ ghi `note` khi `pick.voice && pick.fallback`. `speakTTS` coi như thành công sau `VOICE_WAIT`. `js/core/ui.js` `speak` chỉ báo khi `reason === 'blocked'`. Output `tuvung-speech.mjs`.
- **Cách xác nhận:** jsdom + engine thật (giả lập danh sách giọng); chưa nghe được âm thanh thật.
- **Đề xuất:** Khi `!hasLocalEnglish()` và Kokoro không `ready`, trả `note` hoặc toast một lần trong mỗi phiên, kèm liên kết `#/settings` phần Phát âm. Không gửi câu đọc khi không có giọng nào khớp `en`.

#### TV-8. Phím một chữ (1, 2, R, Space) trong Ôn tập có thể bị NVDA chế độ duyệt nuốt mất — P2 (nghi ngờ, cần NVDA thật)
- **Vai, kịch bản:** V7, T5.
- **Thực tế (jsdom):** Sau khi lật thẻ, tiêu điểm nằm ở `#app-main` (một `div` có `tabindex=-1`), không phải ô nhập hay nút chấm. Với NVDA ở chế độ duyệt, phím 1–6 nhảy theo cấp tiêu đề, R nhảy tới nút radio, Space không tới được trang. Vì vậy phím "2 = Nhớ" có thể không đến `keydown` của trang. Tab tới nút "Nhớ" rồi bấm Enter vẫn dùng được.
- **Bằng chứng:** `js/core/router.js:249-266` (không có `[data-autofocus]` trên mặt sau nên tiêu điểm về `root`). `js/features/review.js` `onKey` gắn ở `document`, và các nút chấm không có `data-autofocus`.
- **Cách xác nhận:** jsdom (vị trí tiêu điểm) + chỉ đọc mã; cần NVDA thật để khẳng định.
- **Đề xuất:** Sau khi lật, đặt tiêu điểm vào nút "Nhớ" (`data-autofocus`). Cân nhắc `role="application"` cho vùng thẻ, hoặc ghi "Trình đọc màn hình: bấm NVDA+Space để dùng phím tắt" cạnh dòng phím.

#### TV-9. Nhập 40 từ nhưng Ôn tập chỉ báo "15 thẻ mới", không nói 25 thẻ còn chờ — P3
- **Vai, kịch bản:** V1, T1.
- **Thực tế:** Màn hình hiện "Cần ôn bây giờ 15 · 0 đến hạn · 15 thẻ mới · ~2 phút". Câu giải thích "Đã đạt giới hạn 15 thẻ mới/ngày (… đang chờ)" chỉ hiện khi đã ôn hết (`review.js` nhánh `total === 0`).
- **Bằng chứng:** `js/features/review.js` `startScreen`: chip giới hạn chỉ có cho `q.totalDue`, không có cho `q.totalNew`.
- **Đề xuất:** Thêm vào chip: "15 thẻ mới (còn 25 chờ, mỗi ngày 15)".

#### TV-10. Thoát sớm "Nhịp nhanh" vẫn chúc mừng "Đã giữ nhịp hôm nay… hoàn thành nhịp ngắn" — P3
- **Vai, kịch bản:** V3, T2.
- **Bước:** Bấm "Nhịp nhanh 5 phút (15 thẻ)" → ôn 3 thẻ → Esc.
- **Thực tế:** Màn hình hiện "Đã giữ nhịp hôm nay · Thẻ đã ôn 3 … Bạn đã hoàn thành nhịp ngắn hôm nay." Tiến độ được lưu đúng (đạt); chỉ có lời chúc mừng là sai.
- **Bằng chứng:** `js/features/review.js` `doneScreen` dùng `run.quick` mà không xét đã ôn hết lượt hay chưa.
- **Đề xuất:** Chỉ dùng lời đó khi `run.idx >= run.items.length`; nếu dừng sớm thì ghi "Đã ôn 3/15 thẻ, tiến độ đã lưu". Có thể thêm lựa chọn "15 phút (~100 thẻ)" cạnh "5 phút".

#### TV-11. Bộ từ gốc 400 từ phải bấm "Nhập Stage" 10 lần — P3
- **Vai, kịch bản:** V1, T1.
- **Thực tế:** Hộp có 10 nút "Nhập Stage", không có nút "Nhập cả 400 từ". Hộp mở đầu bằng 5 câu giải thích (lõi từ điển, IPA, FSRS, sách 4800…). "Stage" là chữ tiếng Anh. Lan không biết nên bắt đầu từ Stage nào.
- **Bằng chứng:** `js/features/shared/forms.js` `vocabPacks`; output `tuvung-t1.mjs` "Số nút Nhập Stage: 10 | có nút nhập cả 400? false".
- **Đề xuất:** Nút chính "Nhập cả 400 từ (ôn 15 từ mới mỗi ngày)", để từng Phần trong mục thu gọn; rút phần giới thiệu còn một câu.

#### TV-12. CSV: dòng trùng trong cùng tệp làm mất nghĩa thứ hai; dòng thiếu từ bị bỏ mà không nói — P3
- **Vai, kịch bản:** V4, T3.
- **Thực tế:**
  - `postpone;hoãn lại`, `postpone;trì hoãn`, `Postpone;hoãn`: chỉ giữ "hoãn lại", hai nghĩa sau bị bỏ, kể cả khi chọn chế độ "Chỉ bổ sung ô còn trống". Tab "Dán danh sách" cũng vậy (`deadline - thời hạn` bị bỏ).
  - Trong khi đó Từ điển Hình ảnh lại gộp nghĩa (`addSenseToCard`), nên hai chỗ xử lý khác nhau.
  - Dòng `;nghĩa không có từ;` bị bỏ im lặng: tóm tắt ghi "9 dòng · 8 từ hợp lệ" nhưng không chỉ ra dòng nào.
  - Lưu xong, toast không nhắc lại rằng "venue" chưa có nghĩa nên chưa vào ôn.
- **Bằng chứng:** `js/domain/vocab.js` `importRows`, `mapDelimitedRows` (`if (item.word) out.push(item)`). Output `tuvung-t3.mjs` mục 1) và 4).
- **Đề xuất:** Thêm chế độ "Gộp nghĩa khác vào thẻ đã có". Liệt kê các dòng bị bỏ (số dòng và lý do) dưới bảng xem trước.

#### TV-13. Kết quả tìm trong sách hiện "tr." trống khi gói không có `bookPage` — P3
- **Thực tế:** Ô kết quả tìm hiện "Stage 06 · Unit 006 · tr." mà không có số trang. Gói dựng bằng công cụ của repo luôn có `bookPage`; gói dựng tay thì không, và bộ kiểm gói không bắt buộc trường này.
- **Bằng chứng:** `js/features/visual-dict.js` `renderSearchHits` dùng `w.bookPage`, trong khi `renderOccurrences` dùng `w.bookPage ?? TA.visualDict.bookPageOf(w.page)`.
- **Đề xuất:** Dùng `bookPageOf` như chỗ còn lại.

### 3. Chưa chạy được ở đây, nên chạy trên máy thật

**Windows**
- CSV xuất thật từ Excel tiếng Việt, cả hai mục "CSV UTF-8" và "CSV (Comma delimited)", để khẳng định TV-1. Thử thêm Google Sheets và LibreOffice.
- Phát âm thật trên Windows 11 tiếng Việt chưa cài giọng Anh, chưa tải Kokoro, trên Chrome và Edge (TV-7): nghe được gì, có giọng Việt đọc từ Anh không.
- Ôn thẻ bằng NVDA + Chrome/Edge, cả chế độ duyệt và chế độ tiêu điểm (TV-8). Kiểm thêm: lời đọc khi lật thẻ, nút chấm, màn hình kết thúc.
- Nhập gói sách thật (~66 MB, 487 ảnh webp) trên máy 4 GB RAM, ổ C gần đầy:
  - thanh % khi gửi;
  - bộ nhớ, vì máy chủ đọc cả gói vào RAM (`fs.readFileSync` rồi `readPackZip` giữ mọi mục, trần 256 MB);
  - lỗi 507 khi thiếu chỗ;
  - phần mềm diệt virus giữ thư mục khi đổi tên (`renameRetry`).

**macOS**
- Giọng Kokoro (khi đã tải) và giọng trình duyệt trên Safari: hai đường phát này chỉ chạy sau một lần `await fetch` (dò `sw-status` và `tts/status`), nên chính sách tự phát của Safari có thể chặn `audio.play()` hoặc `speechSynthesis.speak` vì đã ra khỏi thao tác bấm.
- Ghi `tai-lieu/visual-toeic` vào thư mục ứng dụng khi Nhịp chạy từ chỗ chỉ đọc (DMG, "App Translocation").
- Đường dẫn trong hướng dẫn dòng lệnh đang ghi "PowerShell" và dấu `\`.

**Cả hai hệ điều hành**
- Bố cục hộp "Nhập nhiều từ" với bảng xem trước rộng (nhiều cột).
- Trang sách và ô nghĩa phủ (`fitMeanings` cần kích thước thật).
- Ảnh tải dần trên máy chậm: các thẻ `<img>` chỉ có `decoding="async"`, không có `loading="lazy"`; cần đo trang có hàng chục tranh cắt.
- Kéo thả tệp CSV vào ô; gõ Telex trong ô tìm của Từ điển Hình ảnh.

### Luyện đề, thêm đề

### 1. Bảng kịch bản

| Mã | Vai | Bước đã chạy | Kết quả | Cách chạy |
| --- | --- | --- | --- | --- |
| D1 | V4 | Bài tập → Tạo đề thi thử → 4 bước, thả `de-in.pdf` + `nghe-de-1.wav` + `bang-dap-an.csv` → Tạo → Vào phòng thi | **Đạt** (đề 13 câu, đáp án 13/13, hiện ở Bài tập), nhiều chỗ phải đoán: LD-7, LD-8 | jsdom+máy chủ thật, `node personas/luyende-d1.mjs` |
| D1b | V4 | Như D1, bảng xuất từ Excel (`;`, UTF-8 BOM), không PDF | **Đạt** (đọc được; báo đúng là câu Part 1–2 thiếu chữ/ảnh/PDF) | `LD_FILES=bang-excel.csv LD_STOP=2 node personas/luyende-d1.mjs` |
| D1c | V4 | Bảng hỏng: đáp án "E", câu trùng, thiếu số câu, Part 2 đáp án D | **Lỗi** LD-7 (báo đúng 3 lỗi theo hàng nhưng thiếu lỗi thứ 4, nút "Tiếp tục" vẫn bật) | `LD_FILES=bang-hong.csv LD_STOP=2 …` |
| D2a | V4 | Xuất gói đề vừa tạo ở D1 (có PDF) | **Lỗi** LD-1 (từ chối, "tên tệp không được phép: de-in.pdf"); không có nút xuất trong giao diện: LD-2 | CLI `node tools/content.mjs exam-pack --session …` |
| D2b | V4 | Xuất gói đề không PDF (dựng bằng `mock import`) rồi nhập trên "máy khác" qua Bài tập → Nhập gói đề… | **Đạt** | jsdom, `node personas/luyende-d2.mjs` |
| D2c | V4 | Gói hỏng: zip cắt cụt, WAV đổi đuôi .zip, gói thiếu tệp nghe | **Đạt** (không ghi gì, báo dễ hiểu) | như trên |
| D2d | V4, V6 | Gói giải nén rồi nén lại (deflate, như "Compress" của macOS, "Send to → Compressed folder" của Windows) | **Lỗi** LD-9 ("nhip-goi-de.json không đọc được") | `LD_ZIPS=goi-nen-lai.zip node personas/luyende-d2.mjs` |
| D2e | V4 | Gói trùng ngày với buổi đã có; nhập lại cùng gói | Nhập được nhưng **không hỏi, không báo trước**: LD-4 | như D2b |
| D3 | V2 | Thi thật trọn đề: directions → Part 1–3 theo băng (mốc `start`) → Reading Part 5–7, Review, Finish test → kết quả → Sổ lỗi sai | **Đạt** (chuyển câu theo mốc băng, điểm ước tính có ghi chú, câu sai vào Sổ lỗi sai theo Part) | jsdom, `node personas/luyende-d3.mjs` |
| D3b | V2 | Làm lại câu sai: Kết quả → Bài tập → Làm → "Chỉ làm lại 3 câu sai"; Sổ lỗi sai → "Ôn xoáy" | **Lỗi** LD-3 (câu nghe không có băng, chữ hướng dẫn sai) | `node personas/luyende-d3b.mjs`, `luyende-d3c.mjs` |
| D4 | V3 | Đóng khi đang nghe → mở lại → Tiếp tục; đóng khi đang đọc → mở lại sau 2 phút, sau 20 phút (lùi mốc giờ) | **Đạt một phần**: tiếp đúng câu, giờ còn lại nói rõ; nhưng bài dở không hiện ở đâu khác (LD-5); Luyện không dừng được đồng hồ (LD-6) | `node personas/luyende-d45.mjs`, `luyende-d4b.mjs` |
| D5 | V2 | Phòng thi → Luyện → phạm vi "Part 5" → làm → "Đáp án Part 5" → kết quả "Luyện · Part 5 · 2 phút" | **Đạt**, khó tìm: LD-11 | `node personas/luyende-d45.mjs` |

Không có lỗi JS nào trong các lần chạy (ngoài hai chỗ thiếu của jsdom ở trên). `a11yScan` của trang Tạo đề: không có cảnh báo.

### 2. Đi từng bước như người không đọc tài liệu kỹ thuật

#### Thêm đề (thầy Tuấn, D1): 7 cú bấm + 2 ô, 4 chỗ phải đoán, 1 chỗ cụt

1. Bài tập → **Tạo đề thi thử**.
2. Bước 1 "Thông tin": **Tên đề**, **Ngày làm đề** (đoán 1: giáo viên soạn đề cho học sinh thì "ngày làm đề" là ngày nào? Đề bị gắn vào một
   "buổi học" của lịch), **Phần thi** Cả đề / Chỉ Listening / Chỉ Reading / Mini test và mục "Cấu trúc riêng" về dải câu của đề gốc 200 câu
   (đoán 2: bảng đề tự soạn sẽ thay hết lựa chọn này, nhưng đến bước 2 mới biết).
3. **Tiếp tục: chọn tệp** → thả PDF, tệp nghe, bảng. Nhịp đọc thử bảng ngay: "đọc được 13 câu · Listening 7, Reading 6. Đáp án 13/13" (tốt).
   Nhiều tệp nghe thì phải đặt tên theo mẫu (`part1.mp3`, `p3-32-34.mp3`…), hướng dẫn nằm trong mục gập "Cách đặt tên tệp nghe và ảnh" (đoán 3).
4. **Tiếp tục: đáp án** → ô dán khoá (đoán 4: bảng đã có cột answer, còn phải dán gì?) và lưới câu theo Part (tốt, dễ đọc).
5. **Tiếp tục: tạo đề** → tóm tắt + "Lệnh tương đương (cho trợ lý hoặc dòng lệnh)" → **Tạo đề thi thử** → "Đã tạo đề … 13 câu" → **Vào phòng thi**.
6. Muốn gửi đề cho học sinh: **cụt**. Không có nút xuất gói; lệnh `exam-pack` từ chối đề có PDF (LD-1, LD-2).

#### Nhập gói (học sinh của thầy Tuấn, D2): 4 bước, không xem trước

Bài tập → **Nhập gói đề…** → chọn tệp → hộp hỏi chung chung (không nói gói là đề gì, có thay đề đang có không) → **Nhập gói này** → thông báo.
Lỗi của gói hỏng thì dễ hiểu; gói bị nén lại thì không (LD-9).

#### Thi trọn đề rồi làm lại câu sai (Hùng, D3): đường làm lại câu sai đứt ở câu nghe

Bài tập → **Vào phòng thi** → Thi thật, dự đoán điểm → **Vào phòng thi** → Directions → nghe (câu tự chuyển theo băng) → Reading → Review →
Finish test → hộp "Nộp bài? 0 câu chưa trả lời · còn 4:58" → **Kết quả** (điểm ước tính, đúng theo Part, lỗi theo Part, thời gian).
Màn kết quả có Xem lại từng câu / Sổ lỗi sai / Thi lại, **không có "Làm lại câu sai"**. Phải về Bài tập → **Làm** → **Chỉ làm lại 3 câu sai**:
câu nghe hiện "Câu 7 nằm trong sách hoặc đề của bạn. Đọc câu ở đó…" và không có tiếng (LD-3). Chỗ duy nhất nghe lại được đoạn băng
là "Xem lại từng câu", nhưng ở đó đáp án và lời thoại đã hiện sẵn.

#### Luyện theo Part (D5): làm được, nhưng phải biết trước

Bài tập → **Vào phòng thi** → chọn **Luyện** (lúc này mới hiện "Phạm vi luyện": Cả đề / Cụm / Từng Part) → Part 5 → **Vào phòng thi**.
Không có lối "Luyện Part 5" từ trang Bài tập hay từ Sổ lỗi sai theo Part.

### 3. Danh sách lỗi

#### LD-1. Đề tạo ở trang "Tạo đề thi thử" có PDF đề in thì không đóng gói được — P1
- Vai, kịch bản: V4, D1 → D2.
- Bước tái hiện: tạo đề qua `#/mock/new` với `de-in.pdf` + `nghe-de-1.wav` + `bang-dap-an.csv` (D1, chạy được); rồi
  `node tools/content.mjs exam-pack --session 2026-12-20-de-thi-mini-test-tu-soan-01 --out /tmp/ld-data/goi-de-01.zip`.
- Mong đợi: một zip mang đề (kèm đề in) sang máy học sinh, hoặc ít nhất một câu báo nói rõ vì sao và làm gì.
- Thực tế: mã thoát 1, chỉ in `tên tệp không được phép: de-in.pdf`. Đề không PDF (D2b) thì đóng gói được.
- Bằng chứng: `tools/lib/exam-pack.mjs:15` `FILE_RE` chỉ nhận `wav|mp3|m4a|png|jpe?g|webp`; `collectRefs` (dòng 77–81) ném lỗi với mọi đường
  `tai-lieu/<id>/…` khác loại đó, mà đề có PDF luôn trỏ `exam.paper`/`resources` tới PDF. `docs/agent/de-thi.md` mục 9 nói "Đường .pdf … làm
  lệnh từ chối cả gói", nhưng trang Tạo đề khuyến khích PDF ("Có PDF thì đề in hiện bên trái"). `tools/tests/exam-pack.test.mjs` không có ca PDF.
- Cách xác nhận: CLI thật trên đề do wizard tạo.
- Đề xuất sửa: cho gói mang PDF đề in (kiểm `%PDF` ở đầu tệp, trần cỡ riêng), hoặc hỏi "Gói không kèm đề in (PDF): học sinh cầm sách" rồi
  bỏ `exam.paper` khỏi bản trong gói; câu báo lỗi phải nói tệp nào, vì sao, làm gì tiếp.

#### LD-2. Không có nút "Xuất gói đề" cho đề Nghe–Đọc; lệnh trong Hướng dẫn trỏ tới buổi ETS mặc định — P2
- Vai, kịch bản: V4, D2.
- Bước tái hiện: tìm cách tạo zip trong giao diện (Bài tập, màn "Đã tạo đề", trang buổi học); rồi làm theo `huong-dan.html`: chạy
  `node tools/content.mjs exam-pack`.
- Mong đợi: nút "Xuất gói đề (.zip)" cạnh đề (như trang Nói & Viết đã có cho đề Speaking).
- Thực tế: chỉ có "Nhập gói đề…". Lệnh không kèm `--session` in `Không có buổi 2026-12-12-de-thi-ets-2026.` (mã buổi ETS của riêng Manh).
- Bằng chứng: `grep "Xuất gói" js/` chỉ thấy `sw-library.js:510`, `sw-marker.js:134` (Speaking); `tools/content.mjs:1616`
  `a.session || '2026-12-12-de-thi-ets-2026'`; `huong-dan.html:491` ghi lệnh không có `--session`.
- Cách xác nhận: chỉ đọc mã + CLI.
- Đề xuất sửa: thêm `POST /api/exam-pack/export?session=` bọc `packExam`, nút ở màn "Đã tạo đề" và ở hàng đề thi thử; bỏ mặc định cứng của
  `--session` (thiếu thì liệt kê các buổi có đề thi thử); sửa câu trong Hướng dẫn.

#### LD-3. "Làm lại câu sai" và "Ôn xoáy" với câu nghe của đề thi thử không có tiếng, chữ hướng dẫn bảo "đọc câu trong sách" — P1
- Vai, kịch bản: V2, D3.
- Bước tái hiện: thi xong đề một tệp nghe liền có mốc (D3, sai câu 7 Part 2) → Bài tập → Làm → "Chỉ làm lại 3 câu sai"; hoặc Sổ lỗi sai →
  "Ôn xoáy 3 lỗi".
- Mong đợi: nghe lại đúng đoạn băng của câu 7 rồi chọn lại; màn kết quả có nút "Làm lại câu sai".
- Thực tế: quiz hiện `P2 Câu 7 · Câu 7 nằm trong sách hoặc đề của bạn. Đọc câu ở đó rồi chọn đáp án bên dưới. A B C`, không có `<audio>`;
  Ôn xoáy hiện `Câu 7: (câu nghe) A B C`, cũng không có `<audio>`. Chỉ "Xem lại từng câu" của phòng thi có nút "Nghe lại" (đáp án hiện sẵn).
  Màn kết quả chỉ có Xem lại từng câu / Sổ lỗi sai / Thi lại.
- Bằng chứng: `js/features/quiz.js:52–54` và `js/features/mistakes.js:115,143` chỉ phát `q.audio`/`passage.audio`; đề băng liền
  (`exam.listening.audio` + `cues`) hoặc băng theo Part không có `q.audio`. Nút ở `js/features/exam.js:893–897`.
- Cách xác nhận: jsdom+máy chủ thật (`luyende-d3b.mjs`, `luyende-d3c.mjs`).
- Đề xuất sửa: cho quiz và Ôn xoáy dùng lại phát đoạn băng của phòng thi (`TA.exam.listeningPlan` + đoạn theo `cues`, như "Nghe lại" ở
  `answerCard`) khi câu không có `audio` riêng; câu nghe không có chữ thì ghi "Nghe đoạn băng rồi chọn" thay vì "đọc trong sách"; thêm nút
  "Làm lại N câu sai" ở màn kết quả.

#### LD-4. Nhập gói đề hỏi trước khi đọc gói: không biết đề gì, có thay đề đang có, có trùng ngày — P2
- Vai, kịch bản: V4 (máy học sinh), D2.
- Bước tái hiện: trên máy đã có buổi "Buổi học thường" ngày 2026-12-21, nhập `goi-de-02.zip` (buổi cùng ngày, khác mã); nhập lại lần hai.
- Mong đợi (README D2): hỏi trước khi nhập, báo trùng.
- Thực tế: cả hai lần cùng một hộp hỏi chung "Nhập gói đề vào sổ? … Nếu đã có buổi cùng mã, bản cũ … _cu-". Lần một tạo buổi thứ hai cùng
  ngày không báo gì (trang Tạo đề và `mock new` thì từ chối ngày đã có buổi). Lần hai thay luôn, sau đó mới báo "Bản cũ giữ ở
  _cu-20261216-055305-2026-12-21-de-thi-de-goi-thu-02"; trong ứng dụng không có chỗ xem hay xoá bản `_cu-`.
- Bằng chứng: `js/features/practice.js:38–43` gọi `TA.ui.confirm` trước khi gửi gói; `tools/lib/exam-pack.mjs:295–366` chỉ so mã buổi.
- Cách xác nhận: jsdom+máy chủ thật (`luyende-d2.mjs`).
- Đề xuất sửa: gửi gói lên ở chế độ đọc thử trước (như `dryRun` của `/api/mock`), hộp hỏi ghi tên đề, số câu, có tệp nghe, ngày, và một dòng
  riêng khi đã có đề cùng mã ("Máy này đã có đề này, đã thi 1 lần: thay bằng bản trong gói? Kết quả cũ vẫn giữ") hoặc ngày đã có buổi.

#### LD-5. Bài thi làm dở không hiện ở đâu ngoài chính phòng thi — P2
- Vai, kịch bản: V3, D4.
- Bước tái hiện: vào phòng thi (Luyện, Reading), rời sang `#/`, rồi `#/practice`.
- Mong đợi: mở lên biết ngay có bài thi dở để quay lại.
- Thực tế: trang chủ không nhắc (không có chữ "thi dở/đang thi/Tiếp tục"); hàng ở Bài tập vẫn là "Chưa làm". Chỉ khi mở đúng đề mới thấy
  "Bạn đang thi dở … Tiếp tục".
- Bằng chứng: `js/features/shared/views.js:242–251` `exerciseStatus` không xét `examRun`; `examRun` chỉ được đọc ở `exam.js`, `palette.js`, `mw.js`.
- Cách xác nhận: jsdom+máy chủ thật (`luyende-d4b.mjs`).
- Đề xuất sửa: chip "Đang thi dở · còn m:ss" ở hàng Bài tập (và trang buổi học), một thẻ "Tiếp tục đề …" ở trang chủ.

#### LD-6. Ở chế độ Luyện, đồng hồ phần đọc vẫn chạy khi rời trang, không có nút tạm dừng — P2
- Vai, kịch bản: V3, D4.
- Bước tái hiện: Luyện, phạm vi Reading, rời trang rồi mở lại.
- Mong đợi: Luyện (không phải Thi thật) cho tạm dừng đồng hồ khi bị gọi giữa chừng, hoặc hỏi khi mở lại.
- Thực tế: hộp "Bạn đang thi dở (Luyện): … còn 4:58, đồng hồ vẫn chạy khi bạn rời trang"; hạn giờ tính theo mốc tuyệt đối
  (`run.deadlines.reading`) bất kể chế độ. Cách duy nhất là chọn "Luyện không giới hạn thời gian" từ đầu.
- Bằng chứng: `js/domain/exam.js:907–922` (`tick`), chữ ở `js/features/exam.js:597`.
- Cách xác nhận: jsdom (câu báo) + đọc mã (mốc tuyệt đối).
- Đề xuất sửa: ở Luyện, thêm nút "Tạm dừng" và tự dừng khi `pagehide`/rời trang (cộng thời gian vắng vào hạn giờ); giữ nguyên luật Thi thật.

#### LD-7. Bảng đề có lỗi: nút "Tiếp tục" vẫn bật, lỗi không báo hết một lần, số hàng lệch Excel — P2
- Vai, kịch bản: V4, D1c.
- Bước tái hiện: thả `bang-hong.csv` (BOM, `;`): hàng 101 đáp án "E", hàng 7 Part 2 đáp án D, hàng 101 lặp, hàng thiếu số câu.
- Mong đợi: báo đủ mọi lỗi một lần, số hàng như Excel thấy, chưa sửa thì không đi tiếp.
- Thực tế: "bảng có 3 lỗi, không ghi gì: hàng dữ liệu 1 (câu 101): đáp án "E"…; hàng dữ liệu 3: câu 101 bị lặp…; hàng dữ liệu 4: số câu """;
  lỗi "câu 7: đáp án D vượt quá số lựa chọn" chỉ hiện sau khi sửa ba lỗi kia (thử riêng bằng `mock import --dry-run`). "Hàng dữ liệu 1"
  là hàng 2 trong Excel. Nút "Tiếp tục: đáp án" vẫn bật (`disabled=false`), người dùng đi tới bước 4 mới bị chặn.
- Bằng chứng: output `luyende-d1.mjs` bước [5]–[6]; `js/features/mock-new.js` `nav2()` chỉ khoá khi `busy()` hoặc `arrangement().problems`,
  không xét lỗi của bảng.
- Cách xác nhận: jsdom+máy chủ thật; CLI.
- Đề xuất sửa: khoá "Tiếp tục" khi đọc thử bảng lỗi; gom cả lỗi kiểm đáp án theo số lựa chọn vào cùng danh sách; ghi "hàng 2 (Excel)".

#### LD-8. Trang Tạo đề: hỏi những thứ sẽ bị bỏ, báo trùng ngày muộn, chữ kỹ thuật — P3
- Vai, kịch bản: V4, D1.
- Thực tế (jsdom, `luyende-d1.mjs`): bước 1 bắt chọn Phần thi/Cấu trúc riêng rồi bước 2 mới báo "Bảng đề quyết định số câu…: phần thi và dải câu
  ở bước 1 không dùng"; ngày đã có buổi chỉ hiện ở bước 3–4 sau khi đã gửi tệp (`conflictView`, `mock-new.js`); bước 4 hiện "Lệnh tương đương
  (cho trợ lý hoặc dòng lệnh)"; màn xong vẫn khuyên "Chữ đề trong ứng dụng: nhờ trợ lý điền từ PDF" dù bảng đã có chữ đề.
- Đề xuất sửa: xem mục 4 (luồng hai màn); chuyển "Lệnh tương đương" vào mục nâng cao; câu khuyên chỉ hiện khi đề thật sự thiếu chữ.

#### LD-9. Gói đề bị nén lại (deflate) báo "nhip-goi-de.json không đọc được" — P2
- Vai, kịch bản: V4/V6, D2 (macOS tự giải nén zip tải về; người dùng nén lại bằng "Compress"; Windows "Send to → Compressed folder").
- Bước tái hiện: giải gói `goi-de-02.zip`, nén lại kiểu deflate (`goi-nen-lai.zip`), nhập.
- Thực tế: "Không nhập được gói đề: gói đề không dùng được: nhip-goi-de.json không đọc được". Không ghi gì (tốt), nhưng không nói lý do.
- Bằng chứng: `tools/lib/exam-pack.mjs:175` (`readStored`) chỉ đọc mục "lưu thẳng" (phương thức nén 0); mục nén deflate ra câu chung
  "`<tên> không đọc được`". Câu rõ hơn ("không phải dạng lưu thẳng (gói đề chỉ dùng ZIP stored)", dòng 144) chỉ có ở đường giải tệp nghe,
  và cũng là chữ kỹ thuật.
- Cách xác nhận: jsdom+máy chủ thật.
- Đề xuất sửa: báo "Gói này đã bị giải nén rồi nén lại bằng công cụ khác: hãy dùng đúng tệp .zip gốc" (hoặc đọc được deflate bằng `zlib`, bỏ qua `__MACOSX/`).

#### LD-10. Trang "Làm" (từng câu) của đề thi thử hiện luật của phòng thi — P3
- Thực tế: `#/quiz/<id>` của đề thi thử ghi "Phần nghe phát một lần liền mạch, không dừng, không quay lại câu trước. Phần đọc 5 phút…",
  trong khi chế độ Làm là từng câu, có giải thích. Nguồn: `tools/lib/mock.mjs:554–560` (`instructionsFor`) ghi vào `instructions` của bài, quiz hiện nguyên.
- Cách xác nhận: jsdom. Đề xuất: quiz không hiện `instructions` của bài `kind: mock`, hoặc viết hướng dẫn riêng cho từng chế độ.

#### LD-11. Nộp sớm thì câu đọc bỏ trống bị xếp "Thiếu thời gian"; Luyện theo Part khó tìm — P3
- Thực tế: lần thi nộp khi còn 5:00, 6 câu đọc bỏ trống → Sổ lỗi sai "Thiếu thời gian 6" (`js/domain/exam.js:1031–1035` gán `time` cho mọi câu
  đọc bỏ trống, không xét giờ còn lại). Luyện Part chỉ hiện sau khi chọn "Luyện" trong phòng thi; trang Bài tập, Sổ lỗi sai (lọc theo Part)
  không có lối "Luyện Part này".
- Cách xác nhận: jsdom. Đề xuất: chỉ gán "Thiếu thời gian" khi nộp lúc hết giờ hoặc còn dưới 1 phút; thêm "Luyện Part 5" ở thanh Part của
  Bài tập/Sổ lỗi sai (mở phòng thi với `scope` chọn sẵn).

### 4. Luồng đề xuất (ngắn)

1. **Thêm đề = hai màn.** Màn 1: một ô thả duy nhất (PDF, tệp nghe, bảng, khoá). Nhịp tự nhận loại tệp và hiện ngay lưới câu theo Part kèm
   đáp án, cách xếp tệp nghe, cảnh báo, lỗi theo hàng Excel. Màn 2: tên đề (lấy sẵn từ tên tệp), ngày (mặc định hôm nay, thêm "không gắn buổi
   học"), nút **Tạo đề**. Phần thi, dải câu, số phút Reading vào "Nâng cao", chỉ khi không có bảng.
2. **Màn "Đã tạo đề"** có ba nút: Vào phòng thi · **Xuất gói gửi học sinh (.zip)** (kèm PDF) · Tạo đề khác.
3. **Nhập gói**: chọn tệp → đọc thử → hộp hỏi nói tên đề, số câu, có tệp nghe, trùng đề/ngày → Nhập.
4. **Kết quả thi**: nút chính **Làm lại N câu sai** (câu nghe phát đúng đoạn băng), rồi Xem lại từng câu, Thi lại.
5. **Bài dở**: chip "Đang thi dở · còn m:ss" ở Bài tập, thẻ "Tiếp tục" ở trang chủ; Luyện có nút Tạm dừng.

### 5. Chưa chạy được ở đây, nên chạy tay trên Windows và macOS

- Phát âm thanh thật, độ khớp mốc câu với băng MP3 thật, `mock cues` giải mã MP3 (ffmpeg hoặc WinRT trên Windows), âm lượng, chặn tự phát
  sau khi tải lại trang ("bấm để phát"): jsdom không có media.
- Bố cục phòng thi: đề in PDF bên trái + phiếu bên phải, ngăn kéo phiếu ở 375 px, cuộn đoạn văn Part 6–7, chữ trên màn nhỏ.
- Kéo thả tệp từ Explorer/Finder, tên tệp có dấu (`Đề 1 - phần 3.mp3`), tệp lớn (MP3 cả đề 45 phút, PDF 30 MB): tiến độ, huỷ, gửi tiếp.
- CSV do Excel Windows lưu kiểu "CSV (Comma delimited)" (mã ANSI, không phải UTF-8) và "CSV UTF-8"; Numbers trên Mac; `.xlsx` thật:
  kiểm chữ tiếng Việt có vỡ không (ở đây chỉ thử UTF-8 có BOM).
- Gói zip: tải qua Safari (tự giải nén), Zalo, ổ USB FAT32; nén lại bằng 7-Zip/WinRAR/Finder (LD-9); nhập khi đang thi dở cùng đề.
- Đi vắng thật 20 phút với Thi thật để thấy tự nộp và thông báo "Hết giờ: bài đã được nộp tự động" (ở đây chỉ đọc mã `exam.js:1164–1169`,
  vì lùi mốc giờ trong jsdom không kịp lưu trước khi đóng cửa sổ).

Dữ liệu thử còn lại trong bản làm việc (bị `.gitignore` bỏ qua): `content/sessions/2026-12-20-…`, `2026-12-21-…`, `tai-lieu/`, `content/_inbox/`,
`data/content.js` dựng lại; và `/tmp/ld-data`, `/tmp/ld-may2`.

### Bàn phím và trình đọc màn hình (cả bốn mảng)

### 1. Bảng kịch bản

| Mã | Vai | Kết quả | Ghi chú ngắn | Cách chạy |
| --- | --- | --- | --- | --- |
| Quét 12 trang | V7 | Đạt | `a11yScan` 0 lỗi ở `#/`, `#/review`, `#/vocab`, `#/practice`, `#/sw` (cả tab 2), `#/visual-dict`, `#/notes`, `#/settings`, `#/mock/new`, `#/progress`, `#/mistakes`, `#/calendar`. Mỗi trang đúng 1 `h1`, không nhảy cấp heading. Skip-link có, trỏ `#app-main`. Sau chuyển trang tiêu điểm về `[data-autofocus]` hoặc `<main tabindex=-1>`, `document.title` đổi theo trang. | jsdom+máy chủ thật, `banphim-scan.mjs` |
| Menu "Thêm mới", panel | V7 | Đạt, 2 lỗi P3 | `aria-expanded` đổi đúng, mở menu thì tiêu điểm vào mục đầu, Esc đóng và trả về nút mở. Panel "Thêm từ vựng": `role=dialog aria-modal`, tiêu điểm vào ô nhập đầu, Esc đóng. Xem BP-10, BP-11. | jsdom+máy chủ thật, `banphim-misc.mjs`, `banphim-panel.mjs` |
| S6 | V7 | **Lỗi** | Nút có nhãn, đồng hồ không đọc mỗi giây (tốt) nhưng tiêu điểm rơi về `<body>` sau "Cho phép & kiểm tra mic" và sau "Bắt đầu"; đổi pha (Hướng dẫn → Chuẩn bị → Đang ghi âm → Hết giờ) không được đọc. BP-1, BP-2, BP-15. | jsdom+máy chủ thật+mic giả, `banphim-s6.mjs` (`?q=3&speed=10`) |
| W4 | V7 | **Lỗi** (đạt phần gõ) | Tab không kẹt trong ô viết; gõ `/`, `k`, `?`, `n`, `p` vào ô viết đi thẳng vào chữ, Ctrl K và ⌘K không mở bảng lệnh khi đang làm bài (tốt). Nhưng nút "Câu tiếp"/"Nộp bài" nằm trước ô viết, đồng hồ không có nhãn, hết giờ chuyển phần im lặng. BP-3, BP-4. | jsdom+máy chủ thật+bộ máy thật, `banphim-w4.mjs` |
| T5 | V7 | Đạt | Enter bắt đầu, Space lật, phím số chấm, R nghe; mọi phím có `<kbd>` ghi chú; đáp án được đọc qua `#sr-status` ("renovation: sự cải tạo…"), hết lượt đọc "Xong lượt ôn: 6 thẻ"; tiêu điểm không rơi về body (sau lật về `<main>`, sau chấm về nút "Hiện đáp án"). | jsdom+máy chủ thật, `banphim-t5.mjs` |
| D6 | V7 | Đạt có lưu ý | Dòng ghi chú phím "A–D chọn · N câu sau · P câu trước · M đánh dấu · R Review", tiêu điểm vào tiêu đề câu khi chuyển câu, hộp "Nộp bài?" là `alertdialog` giữ Tab, Esc quay lại, kết quả được đọc ("Đã nộp bài: 0/4 câu đúng"), trang kết quả có `h1`. Phím chữ trong ô nhập không bị cướp (exam.js:1401). Lỗi: BP-5, BP-6, BP-12, BP-16. | jsdom+máy chủ thật, `banphim-d6.mjs`, `banphim-misc.mjs` |
| Quiz (`#/quiz/:id`) | V7 | Chỉ đọc mã | `onKey` bỏ qua ô nhập (quiz.js:448), kiểm tra câu đọc "Chính xác / Chưa đúng: đáp án là …" (quiz.js:386), kết quả đọc (quiz.js:398). Trong jsdom trang đặt tiêu điểm vào ô "dự đoán %" nên script không bấm được "Bắt đầu" tự động; không đủ giờ làm lại. | chỉ đọc mã |
| N1 | V6 | **Lỗi** | ⌘K chạy (palette.js:160 nhận `metaKey`), ⌘S lưu ghi chú cũng chạy. Nhưng mọi chữ hướng dẫn ghi "Ctrl", không có chỗ nào phát hiện Mac; phím Chép chính tả Ctrl ←/→ không dùng được trên Mac. BP-7, BP-8, BP-14. | chỉ đọc mã + grep |
| N2 (phần bàn phím) | V5+V7 | **Lỗi** | Khi bộ máy đang khởi động, trang `#/sw` vẽ lại cả thân trang mỗi 2 giây: tiêu điểm ở "Kiểm tra lại" bị mất về `<body>`. BP-9. | jsdom+máy chủ thật, `banphim-n2.mjs` |
| N3 | V5 | Đạt (đọc mã) | Ứng dụng chạy qua 127.0.0.1 nên mất Internet không ảnh hưởng lưu/học; nút cần mạng có ghi "cần mạng" (mw.js:689, 695); lỗi tra trực tuyến, tìm ảnh báo tiếng Việt và vẫn hiện phần từ điển trên máy (forms.js:31-40, 322); nhận dạng giọng lần đầu báo cần mạng (domain/sw.js:339); phông Google không chặn hiển thị. Không giả lập được mất mạng thật trong jsdom (xem mục 3). | chỉ đọc mã |

### 2. Danh sách lỗi

Tổng: 0 P0, 0 P1, 9 P2, 7 P3.

#### BP-1. Phòng luyện Speaking làm mất tiêu điểm về `<body>` sau mỗi lần đổi màn — P2
- Vai, kịch bản: V7 (Khoa, NVDA, chỉ bàn phím), S6.
- Bước: `#/sw/speaking/pack:mock-001?q=3` → Tab tới "Cho phép & kiểm tra mic" → Enter → chờ → Tab tới "Bắt đầu luyện 1 câu" → Enter.
- Mong đợi: tiêu điểm nằm trên nút vừa bấm (hoặc trên thông báo/khối mới), NVDA đọc được màn mới.
- Thực tế: ngay sau Enter ở "Cho phép & kiểm tra mic", `document.activeElement` = `BODY`; sau "Bắt đầu" cũng `BODY` trong suốt màn Hướng dẫn và lúc ghi âm. Nút "Bỏ qua hướng dẫn" có nhưng không được đưa tiêu điểm tới; Tab tiếp theo bắt đầu lại từ đầu trang.
- Bằng chứng: output `banphim-s6.mjs`: `right after mic click focus= BODY`, `t+0.7s … t+8.4s focus=BODY | phase=Hướng dẫn`. Mã: `sw-speaking-practice.js` thay `stageEl.innerHTML` ở ≥17 chỗ (757, 794, 940–1015, 1066, 1194, 1268–1388, 1512) mà chỉ đặt tiêu điểm một lần (dòng 770, thẻ "Làm lại câu này").
- Cách xác nhận: jsdom+máy chủ thật+bộ máy thật, mic giả.
- Đề xuất: sau mỗi lần vẽ `stageEl`, đưa tiêu điểm vào tiêu đề màn (h2 `tabindex=-1`) hoặc nút chính của màn (nút vừa bấm nếu còn, "Bỏ qua hướng dẫn", "Bắt đầu"); dùng chung một hàm `focusStage()`.

#### BP-2. Đổi pha Speaking (Chuẩn bị / Đang ghi âm / Hết giờ) không được đọc; đồng hồ không có nhãn — P2
- Vai, kịch bản: V7, S6 ("nghe giờ còn lại").
- Bước: như BP-1, đi qua Hướng dẫn ("Bỏ qua hướng dẫn"), chờ tới lúc ghi âm.
- Mong đợi: NVDA nghe "Chuẩn bị 45 giây", "Bắt đầu nói, 30 giây", "Còn 10 giây", "Hết giờ"; không đọc mỗi giây.
- Thực tế: `#sr-status` rỗng suốt lượt; chip pha `[data-sw-sp-phase]` và đồng hồ `[data-sw-sp-timer]` không có `aria-live`, không có `role=timer` hay nhãn. Tín hiệu duy nhất là tiếng bíp trước khi ghi (dòng 696). Không đọc mỗi giây (đạt), nhưng cũng không đọc gì.
- Bằng chứng: output `banphim-s6.mjs`: `phase=Đang ghi âm | clockLabel=RESPONSE TIME | sr= `. Mã: `sw-speaking-practice.js:103-107` (markup đồng hồ), `367-372` (`setPhase` chỉ đổi chữ chip), không có lời gọi `TA.ui.announce` trong tệp.
- Cách xác nhận: jsdom+máy chủ thật+mic giả, đọc mã.
- Đề xuất: trong `setPhase` gọi `TA.ui.announce` với tên pha + số giây ("Chuẩn bị: 45 giây"); thêm mốc 10 giây cuối; đặt `role="timer" aria-label="Thời gian còn lại"` cho đồng hồ.

#### BP-3. Phòng luyện Writing không báo sắp hết giờ, hết giờ chuyển phần im lặng — P2
- Vai, kịch bản: V7, W4 (và V2/V3 khi không nhìn đồng hồ).
- Bước: `#/sw/writing/writing:writing-001/practice` → "Bắt đầu làm đủ 8 câu" → "Tiếp tục" → viết câu 1.
- Mong đợi: như phòng thi Reading (exam.js:1423-1426 đọc "Còn 5 phút", "Còn 1 phút"): báo trước khi hết giờ phần và báo khi chuyển phần.
- Thực tế: `countdown` chỉ vẽ chữ và thêm lớp `is-low` khi ≤ 60 giây; hết giờ thì `Promise.race` kết thúc, phần sau hiện và tiêu điểm nhảy vào ô viết câu mới mà không có lời báo. Đồng hồ là `<span class="sw-clock__time">08:00</span>` không nhãn, không `role=timer` (khác phòng Speaking có chữ "Thời gian").
- Bằng chứng: output `banphim-w4.mjs`: `clock box now: <div class="sw-clock"><span class="sw-clock__time" data-sw-wr-timer="">07:59</span>…`. Mã: `sw-writing-practice.js:176-177`, `427-457` (countdown không announce), `814-815`.
- Cách xác nhận: jsdom+máy chủ thật (markup), đọc mã (hết giờ; không chờ đủ 8 phút trong jsdom).
- Đề xuất: announce ở 5 phút, 1 phút và khi hết giờ ("Hết giờ câu 1–5, chuyển sang câu 6"); thêm `role="timer"` + nhãn ẩn "Thời gian còn lại".

#### BP-4. Writing: nút "Câu tiếp"/"Nộp bài Writing" đứng trước ô viết, Tab từ ô viết đi ra khỏi bài — P2
- Vai, kịch bản: V7, W4.
- Bước: vào câu 1 như BP-3, gõ chữ, nhấn Tab để tới nút sang câu.
- Mong đợi: Tab từ ô viết tới "Câu tiếp" (hoặc có phím tắt sang câu được ghi chú).
- Thực tế: thứ tự Tab trong `<main>`: Thoát → Ẩn giờ → **Câu tiếp** → Câu 1…Câu 5 → Copy, Cut, Paste, Undo, Redo → **ô viết**. Sau ô viết không còn gì trong bài; Tab ra chân trang (trên trình duyệt thật chân trang ẩn ở chế độ tập trung, nên Tab ra thanh trình duyệt). Người dùng NVDA phải Shift+Tab 13 lần để tới "Câu tiếp". `role="toolbar"` có 5 điểm dừng Tab và không có phím mũi tên như mẫu ARIA toolbar.
- Bằng chứng: output `banphim-w4.mjs` (MAIN TAB ORDER), `Tab from textarea -> A "Hướng dẫn sử dụng"`. Mã: `sw-writing-practice.js:180` (`[data-sw-wr-nav]` trong thanh trên), `622-648`.
- Cách xác nhận: jsdom+máy chủ thật.
- Đề xuất: thêm một hàng nút điều hướng (Back/Câu tiếp/Nộp) ngay sau ô viết (giữ thanh trên cho người nhìn), hoặc phím tắt Alt+N/Alt+P có ghi chú; toolbar dùng tabindex lăn (một điểm dừng, mũi tên trái/phải).

#### BP-5. Phòng thi: chọn đáp án bằng phím A–D (và M đánh dấu) không có phản hồi cho trình đọc màn hình — P2
- Vai, kịch bản: V7, D6.
- Bước: vào đề thử → "Vào phòng thi" → N (sang câu 101) → nhấn A.
- Mong đợi: NVDA đọc "Đã chọn A" (hoặc tên đáp án); M đọc "Đã đánh dấu câu 101".
- Thực tế: tiêu điểm đứng ở tiêu đề "Câu 101", `aria-checked` đổi trên nút đáp án không có tiêu điểm, `#sr-status` giữ nguyên câu cũ "Còn 5 phút". Không có tiếng gì xác nhận đã chọn.
- Bằng chứng: output `banphim-d6.mjs`: `press a prevented=true focus=H2#exam-q-q101 … live=Còn 5 phút`. Mã: exam.js chỉ gọi `announce` ở 1005 (nộp bài) và 1423-1426 (giờ).
- Cách xác nhận: jsdom+máy chủ thật.
- Đề xuất: trong `dispatch` cho lệnh `answer`/`mark`/`confident` gọi `announce` ngắn ("Câu 101: chọn A"); với phiếu trả lời (advance) đọc thêm câu kế.

#### BP-6. Phòng thi: mũi tên trái/phải trên một đáp án (role=radio) đổi câu thay vì đổi đáp án — P2
- Vai, kịch bản: V7, D6.
- Bước: chế độ Luyện → câu 101 → Tab tới đáp án B (role=radio) → nhấn → (như mọi nhóm radio).
- Mong đợi: theo mẫu radiogroup, mũi tên chuyển giữa A–D; nhóm chỉ là một điểm dừng Tab.
- Thực tế: → sang "Question 2 of 4" và tiêu điểm nhảy lên tiêu đề "Câu 102". Bốn nút đáp án đều là điểm dừng Tab (không tabindex lăn). Phím → = câu sau là thiết kế có test (`tools/tests/exam.test.mjs:674`), nhưng test không phủ trường hợp tiêu điểm ở trong nhóm radio.
- Bằng chứng: output `banphim-misc.mjs`: `ArrowRight on radio prevented= true pos now= Question 2 of 4`. Mã: exam.js:1385-1405 (không loại trừ `[role=radio]`), 353-354.
- Cách xác nhận: jsdom+máy chủ thật.
- Đề xuất: khi `e.target.closest('[role=radiogroup]')`, mũi tên (cả lên/xuống) chuyển và chọn đáp án trong nhóm, giữ N/P cho câu sau/trước; dùng tabindex lăn cho nhóm.

#### BP-7. Trên Mac mọi chữ hướng dẫn vẫn ghi "Ctrl" (⌘K vẫn chạy) — P2
- Vai, kịch bản: V6 (Vy, MacBook), N1.
- Bước: mở Nhịp trên Mac, đọc nút kính lúp, chân trang, Hướng dẫn mục Phím tắt, nút Lưu ghi chú.
- Mong đợi: hiện ⌘ K, ⌘ S… trên Mac (hoặc "Ctrl/⌘").
- Thực tế: không có chỗ nào phát hiện hệ điều hành (grep `isMac|navigator.platform|userAgentData` trong `js/` = 0). Chữ cố định: `index.html:49` `aria-label="Tìm kiếm (Ctrl K)"` + `title="Tìm kiếm · Ctrl K"`, `index.html:106` chân trang `<kbd>Ctrl</kbd> <kbd>K</kbd>`; `notes.js:196` "Lưu Ctrl S"; `sw-marker.js:129-130, 199` Ctrl+Z/Ctrl+Y (trên Chrome Mac ⌘Y mở Lịch sử, dù mã nhận ⌘⇧Z); `sw-library.js:397, 400`, `shared/forms.js:129, 513` "dán (Ctrl V)"; nhiều toast "nhấn Ctrl C" (sw.js:488, settings.js:631, upload.js:221…); `huong-dan.html` 27 chỗ "Ctrl", bảng Phím tắt (dòng 712-748) không có cột/ghi chú Mac; phím `Alt M` (mw.js) trên Mac là Option. Bảng lệnh mở được bằng ⌘K (palette.js:160) và ⌘S lưu ghi chú (notes.js:380): chức năng đúng, chỉ chữ sai.
- Cách xác nhận: chỉ đọc mã + grep.
- Đề xuất: một hàm `TA.util.mod()` trả "⌘" hay "Ctrl" theo `navigator.userAgentData?.platform || navigator.platform`, dùng khi vẽ `<kbd>` và toast; trong huong-dan.html thêm một dòng "Trên Mac: Ctrl → ⌘, Alt → Option".

#### BP-8. Chép chính tả: phím Ctrl ← (lùi 2 giây) và Ctrl → (hiện đáp án) không dùng được trên Mac; F1 trên Mac là phím độ sáng — P2
- Vai, kịch bản: V6, N1.
- Bước: trên macOS, mở một bài chép chính tả, con trỏ ở ô gõ, nhấn Ctrl ← hoặc ⌘ ←.
- Mong đợi: lùi 2 giây.
- Thực tế (đọc mã): `dictation.js:1166-1167` chỉ nhận `e.ctrlKey && !e.metaKey`. macOS mặc định gán Control+←/→ cho "Chuyển sang Space trái/phải" (Mission Control) nên trình duyệt không nhận phím; ⌘← bị loại vì `!e.metaKey`. F1 (gợi ý, dòng 1165) trên bàn phím Mac mặc định là giảm độ sáng, phải giữ fn. Bảng phím trên màn (dòng 545-551) và huong-dan.html:445-446, 729-733 chỉ ghi Ctrl, F1.
- Cách xác nhận: chỉ đọc mã (không có máy Mac); nên thử tay trên Mac.
- Đề xuất: trên Mac dùng ⌥← / ⌥→ hoặc ⌘⇧← (hoặc nhận cả Alt+mũi tên ở mọi nền tảng), F1 thêm phím thay thế (vd. Ctrl/⌘ + H) và ghi chú theo nền tảng.

#### BP-9. Trang Nói & Viết lúc bộ máy đang khởi động vẽ lại cả trang mỗi 2 giây, làm mất tiêu điểm — P2
- Vai, kịch bản: V5 (máy yếu, khởi động lâu tới 2 phút) + V7; N2.
- Bước: mở `#/sw` ngay khi máy chủ vừa chạy, Tab tới "Kiểm tra lại", chờ 2 giây.
- Mong đợi: tiêu điểm giữ trên nút; vùng trạng thái chỉ đọc khi trạng thái đổi.
- Thực tế: sau 2,3 giây `activeElement` = `BODY`, khối `.sw-status[aria-live]` là nút DOM mới. `check({polling:true})` gọi `paint()` mỗi `POLL_MS = 2000`, `paint` gán `body.innerHTML` toàn bộ (cả lúc trạng thái không đổi), nên người dùng bàn phím không giữ được vị trí và trình đọc có thể đọc lại thẻ trạng thái nhiều lần.
- Bằng chứng: output `banphim-n2.mjs`: `focus before=BUTTON.btn "Kiểm tra lại" after 2.3s=BODY | same live section node? false`. Mã: `js/features/sw.js:11, 350-364, 394-395`.
- Cách xác nhận: jsdom+máy chủ thật+bộ máy thật.
- Đề xuất: chỉ vẽ lại khi `state`/`message` đổi; khi vẽ lại, nhớ khoá tiêu điểm (`TA.router.focusKey`) và đặt lại như router vẫn làm; giữ một vùng live cố định, chỉ đổi chữ trong đó.

#### BP-10. Menu "Thêm mới" và "⋯": Tab ra khỏi menu vẫn để menu mở, `aria-expanded="true"` — P3
- Vai, kịch bản: V7.
- Bước: Tab tới nút "+" → Enter → Tab qua hết các mục.
- Thực tế: tiêu điểm sang "Thêm tuỳ chọn" nhưng menu-add vẫn hiện, `aria-expanded=true`; mũi tên ↓ không chuyển mục (đứng yên ở "Từ vựng mới").
- Bằng chứng: `banphim-misc.mjs`: `Tab out of menu -> BUTTON.btn "Thêm tuỳ chọn" | menu still open? true expanded= true`. Mã: `js/app.js:134-171` (chỉ đóng khi click hoặc Esc).
- Đề xuất: đóng menu khi `focusout` ra ngoài `.menu-wrap`; thêm ↑/↓/Home/End giữa các mục.

#### BP-11. Panel "Nhập nhiều từ": hai tab có `role=tab` nhưng thiếu tabpanel, aria-controls, phím mũi tên — P3
- Bằng chứng: `banphim-panel.mjs`: `sel=true ti=null controls=null … tabpanel= 0`, → không đổi tab. Mã: `shared/forms.js:727-729, 900`. (Trang `#/sw` làm đúng mẫu: sw.js:130-145, 473.)
- Đề xuất: chép cách làm của sw.js (tabindex lăn, ←/→, `aria-controls` + `role=tabpanel`), hoặc bỏ `role=tab` và dùng `aria-pressed`.

#### BP-12. Hộp "Nộp bài?" của phòng thi: Esc/"Quay lại" trả tiêu điểm về tiêu đề câu, không về nút "Finish test" — P3
- Bằng chứng: `banphim-d6.mjs`: `after Esc focus= H2#exam-q-q103`. Hộp có bẫy Tab và Esc tốt (exam.js:1393-1399).
- Đề xuất: nhớ nút mở hộp (Finish test hoặc phím) và trả tiêu điểm về đó khi huỷ.

#### BP-13. Writing: `role="navigation"` cho dãy nút Câu 1–5 dùng `aria-pressed` — P3
- Mã: `sw-writing-practice.js:602-609`. NVDA đọc "Câu 1 nút bật, đã nhấn" thay vì "câu hiện tại".
- Đề xuất: dùng `aria-current="step"` cho câu đang làm thay cho `aria-pressed`.

#### BP-14. Trên Mac, Ctrl+K trong ô nhập mở bảng lệnh thay vì xoá tới cuối dòng — P3
- Mã: `palette.js:159-164` bắt Ctrl/⌘+K kể cả khi đang gõ (`typing` chỉ dùng cho phím `/`). Trên macOS Control+K là phím soạn thảo chuẩn trong ô chữ.
- Đề xuất: trên Mac chỉ nhận ⌘K; trên Windows giữ Ctrl K.

#### BP-15. Tranh và tài liệu câu 8–10 chỉ có alt chung chung — P3
- Mã: `sw-speaking-practice.js:158` `alt="Tài liệu tham khảo câu 8–10"`, `950` `alt="Tranh câu ${q}"`, `sw-writing-practice.js:575`.
- Thực tế: người dùng trình đọc màn hình không đọc được lịch, bảng biểu câu 8–10 (chỉ là ảnh). Tả tranh câu 3–4 và Writing 1–5 về bản chất không làm được nếu không nhìn; nên ghi rõ giới hạn này trên trang thay vì để người dùng tự phát hiện.
- Đề xuất: cho gói đề thêm trường chữ tuỳ chọn (`document_text`) hiện trong `<details>` hoặc `sr-only`; với tranh, ghi một dòng hướng dẫn ở màn bắt đầu.

#### BP-16. Đề có giờ đọc ≤ 5 phút đọc "Còn 5 phút" ngay khi vào thi — P3
- Bằng chứng: `banphim-d6.mjs`, sr-status "Còn 5 phút" ngay ở màn Directions. Mã: exam.js:1423 (`remaining <= 300` không kiểm tra tổng giờ).
- Đề xuất: chỉ báo mốc 5 phút khi tổng thời gian > 5 phút (mini test, đề ngắn).

### 3. Chưa chạy được ở đây, nên chạy tay trên máy thật

Windows + NVDA (V7), Chrome/Edge:
- Bẫy Tab của panel (`ui.js:193-200` lọc theo `offsetParent`) và trả tiêu điểm khi đóng panel (`ui.js:153-155` lọc `getClientRects`): jsdom không đo được.
- Sau chuyển trang tiêu điểm đặt vào `<main tabindex=-1>` không có tên: kiểm tra NVDA đọc gì (chỉ "vùng chính" hay cả trang). Nếu đọc dài, nên đưa tiêu điểm vào `h1` (`tabindex=-1`).
- Trên trang Ôn tập sau khi lật thẻ, tiêu điểm vào `<main>` đồng thời `#sr-status` đọc "từ: nghĩa": nghe có bị đọc hai lần không.
- Hộp xác nhận `TA.ui.confirm` (thẻ `<dialog>` gốc): NVDA đọc tiêu đề + mô tả, tiêu điểm về nút mở khi đóng.
- Phòng thi ở chế độ duyệt (browse mode) của NVDA: phím chữ A–D, N, P có tới trang không, hay NVDA dùng cho điều hướng nhanh (N trong NVDA = "khối chữ không phải liên kết kế tiếp", B = nút). Cần thử bật chế độ tập trung (`role="application"` cho vùng thi hoặc hướng dẫn NVDA+Space) — có thể là lỗi lớn hơn BP-5/BP-6 khi dùng thật.
- Speaking với micro thật: âm bíp, giọng đọc đề (Kokoro chưa tải được), nghe đồng hồ bằng NVDA.
- Toast có nút (vd. "Nội dung lớp: … Mở") tự ẩn sau 6 giây: người dùng Tab tới kịp không (toast nằm cuối DOM).

macOS (V6), Safari và Chrome:
- ⌘K mở bảng lệnh, ⌘S lưu ghi chú, ⌘Z/⌘⇧Z ở trang đánh mốc video.
- BP-8: Ctrl ←/→ ở Chép chính tả (Mission Control), F1 gợi ý.
- Alt M (Option M) mở ô tra Merriam-Webster (mw.js:609-610 theo phím vật lý).
- Safari: Tab mặc định không đi qua link (cần Option+Tab hoặc bật "Press Tab to highlight each item"): Khoa/Vy dùng bàn phím trên Safari sẽ bỏ qua toàn bộ `<a class="btn">` (Thoát, "Làm từng câu", các link trong menu ⋯). Nên ghi chú trong huong-dan.html.
- VoiceOver: đọc `role=timer`, `alertdialog` của phòng thi.

N3 mất mạng thật: rút mạng khi đang ôn, đang tra từ, khi bộ máy Nói & Viết khởi động và lần phân tích đầu. Ghi chú: trong lần chạy `banphim-n2.mjs`, proxy của máy này ghi nhận bộ máy (không phải script của tôi) có gọi `huggingface.co` lúc khởi động và bị chặn; trang vẫn sang "sẵn sàng". Nên đo trên máy thật mất mạng xem khởi động có chờ lâu hơn không.

### Ghi chú môi trường
