# Kết quả kiểm thử người học mới

Ngày 23–24/12/2026, trên commit `35e1789` (Nhịp 2.7.2 và phần "Chưa phát hành"). Đợt này **chỉ tìm lỗi, chưa sửa mã**. Thiết kế: `thiet-ke.md`; kịch bản: `README.md`.

> **Cập nhật 24/12:** M1–M6 đã sửa, có bài kiểm thử ở `tools/tests/nguoi-hoc-moi.test.mjs` và đã thử lại trên trình duyệt thật (máy chủ và `index.html`). Phần dưới mô tả bản trước khi sửa.
>
> **Cập nhật 24/12, đợt hai:** 20 lỗi P2 (M7–M26), M28 và M43 đã sửa; bài kiểm thử ở `tools/tests/nguoi-hoc-moi-p2.test.mjs`, `tools/tests/exam-pack.test.mjs`, `engine/tests/test_first_use_and_clock.py`, `engine/tests/test_noise_and_invented_words.py`, và đã thử lại trên trình duyệt thật, so với bản cũ. Ba điều chỉ thấy khi tìm nguyên nhân:
> - **M26 nặng hơn mô tả:** mốc 0 giây là dấu hiệu Whisper bịa ra 11–20 từ người học không nói. Bản ghi thử bắt đầu giữa câu nên gặp nhiều; người thật bắt đầu nói sau tiếng bíp thì ít gặp hơn.
> - **M24:** câu 8–10 chỉ đọc câu hỏi bằng giọng máy, nên máy không có giọng thì người học không biết câu hỏi là gì.
> - **M11:** ô chọn chất lượng Whisper không có tác dụng (luôn chạy một mức).
>
> Chưa kiểm được: M14 chỉ thử với lời đáp giả lập (không gọi YouTube); M22 thử trên Chromium của Linux, chưa thử trên Edge, Chrome của Windows và macOS. Lúc đó còn P3: M27, M29–M42.
>
> **Cập nhật 24/12, đợt ba:** 15 lỗi P3 còn lại (M27, M29–M42) đã sửa, nên cả 43 lỗi đã xong. Bài kiểm thử ở `tools/tests/nguoi-hoc-moi-p3.test.mjs`, `tools/tests/persona-speaking.test.mjs`, `engine/tests/test_small_learner_fixes.py` và `tools/features-e2e.py` (bước `doc-chon-tu`, thêm phần kiểm ở `thi-ban-phim` và `noi-viet`); đã thử lại trên trình duyệt thật, so với bản cũ. M29 còn nằm ở tab Bài học của buổi học, đã sửa cùng lúc. Mục 3 (giao diện và trải nghiệm) là góp ý riêng, chưa làm.

## 1. Kết luận

**Chưa nên đưa bản này cho người học khác.** Có ba lỗi làm mất chữ trong Ghi chép, ghi âm shadowing không hoạt động, và người mới mở ra không có đề nào để làm.

| Mảng | Người mới dùng được chưa | Vì sao |
| --- | --- | --- |
| Ghi chép | **Dùng được nhưng dễ mất chữ** | Tải lại trang khi chưa lưu là mất hết, không được hỏi. Hai cửa sổ cùng sửa một ghi chú thì bản lưu sau đè bản lưu trước |
| Chép chính tả | **Dùng tốt nếu vào được** | Chấm, hẹn ôn, bỏ dở rồi làm tiếp đều đúng. Nhưng trên máy trống không có nút nào dẫn tới |
| Shadowing (Đọc theo) | **Chưa dùng được** | Bấm Ghi âm là tự dừng ngay, bản ghi rỗng |
| Nghe & đọc | **Dùng được khi đã có đề** | Chấm điểm và Sổ lỗi sai khớp đếm tay, không mất bài khi tắt Nhịp. Máy trống thì không có đề và không chỉ chỗ lấy đề |
| Nói | **Dùng được sau khi cài bộ máy** | Giờ đúng chuẩn ETS, đủ 11 bản ghi. Vướng ở lời hướng dẫn cài, tải mô hình và bản ghi ồn |
| Viết | **Dùng được, ổn nhất** | Chữ còn nguyên khi đóng tab hoặc tắt Nhịp. Không có lỗi P0, P1 |

**Nên sửa trước khi phát hành, theo thứ tự:** M1, M2, M3 (mất chữ) → M4 (ghi âm) → M5 (thêm buổi hai lần) → M6 (lối vào chép chính tả) → M20 (máy trống không có đề).

**43 kịch bản:** 18 Đạt, 23 có lỗi, 2 Chưa chạy. **Bấm nút:** 1.928 nút khác nhau trên 44 màn hình, **không có nút chết**.

## 2. Lỗi

Mức: **P0** mất dữ liệu hoặc không làm tiếp được; **P1** tính năng chính hỏng hoặc sai; **P2** gây bối rối; **P3** đánh bóng.
Cột "Kiểm chứng": **2 bên** là người tìm ra và một bên khác (agent kiểm chứng hoặc phiên chính) đều tái hiện được; **1 bên** là chỉ người tìm ra thấy.

### P0 và P1

| Mã | Mức | Lỗi | Cách thấy lại | Chỗ trong mã | Kiểm chứng |
| --- | --- | --- | --- | --- | --- |
| M1 | P0 | Ghi chú đang viết mất sạch khi tải lại trang hoặc đóng tab; không hỏi, không có bản nháp | Ghi chép mới, gõ vài dòng, tải lại trang | `js/features/notes.js:646` chỉ chặn chuyển trang trong ứng dụng; phòng Viết đã có cách chặn ở `sw-writing-practice.js:325` | 2 bên |
| M2 | P0 | Hai cửa sổ cùng sửa một ghi chú: bản lưu sau đè mất bản lưu trước. Lời nhắc còn bảo "lưu nội dung đang soạn để đồng bộ" | Mở cùng ghi chú ở A và B, sửa cả hai, lưu A rồi lưu B | `js/features/notes.js`, phần lưu không so phiên bản | 2 bên |
| M3 | P0 | Lưu ghi chú đã bị xoá ở cửa sổ khác: báo "Đã lưu ghi chép" nhưng không còn gì | B đang viết, A xoá ghi chú, B bấm Lưu | `js/features/notes.js`, phần lưu không kiểm ghi chú còn hay đã xoá | 2 bên; kết quả tuỳ thời điểm, có lần B thấy "Không tìm thấy" và chữ cũng mất |
| M4 | P1 | Đọc theo: bấm Ghi âm thì tự dừng sau vài mili giây, bản ghi 110 byte | Chép xong một bài, Đọc theo, Ghi âm | `js/features/dictation.js:1273` gọi vẽ lại trang, phần dọn dẹp ở dòng 1207–1211 tắt luôn bộ ghi | 2 bên, mọi lần |
| M5 | P1 | Hai cửa sổ đang mở khi nội dung lớp có buổi mới: buổi, từ và bài tập bị thêm hai lần (3 buổi thay vì 2, 12 từ thay vì 8) | Mở hai cửa sổ, `npm run build` với một buổi mới | `js/app.js`, `reloadContent` và `syncContent` chạy ở cả hai cửa sổ | 2 bên, 3/3 máy |
| M6 | P1 | Máy trống không có liên kết nào tới Chép chính tả hay Đọc theo; chỉ có Ctrl K hoặc tab trong buổi học | Mở máy trống, tìm ở menu, nút "+", trang chủ | `js/features/dictation.js:907` đăng ký trang nhưng không có mục điều hướng | 2 bên |

Agent xếp M1–M3 ở P1 (agent kiểm chứng xếp M3 ở P2). Tôi nâng lên P0 vì thang của dự án ghi "mất dữ liệu" là P0. M1 ai cũng có thể gặp; M2, M3 và M5 chỉ gặp khi mở hai cửa sổ.

### P2

| Mã | Mảng | Lỗi | Chỗ trong mã | Kiểm chứng |
| --- | --- | --- | --- | --- |
| M7 | Ghi chép | Lọc theo Part bỏ sót ghi chú của buổi đã chọn Part đó, trừ khi tiêu đề hay nội dung có chữ "Part 5" | `js/domain/notes.js:587` đọc `s.part`, buổi lại lưu `s.parts` | 2 bên; agent kiểm chứng không tái hiện, phiên chính chạy lại thì thấy và rõ điều kiện |
| M8 | Ghi chép | Sơ đồ có mã hỏng vẫn báo "Hợp lệ", chèn được, vẽ ra một nút "x" | `js/domain/mermaid-lite.js` | 2 bên |
| M9 | Chung | Sau nhiều nút, con trỏ bàn phím về đầu trang: Studio sơ đồ, checklist, nhích mốc, Kiểm tra lại, Khởi động lại bộ máy, kiểm tra mic, Lưu tên, Xoá đề, Lưu tự đánh giá, Chụp khung hình | nhiều trang vẽ lại cả khung | 2 bên; một phần của BP-1 |
| M10 | Chung | Tải lại trang ngay sau khi sửa thì lần sau báo "Có N thay đổi chưa lưu… không gửi lên", kèm chữ `nhip-toeic:outbox-bo-qua`. Báo nhầm: 0/30 lần mất dữ liệu | `js/core/remote.js:340` | 2 bên |
| M11 | Chép chính tả | Tách lời tự động ra 8 câu thay vì 6, "3:30 p.m." vỡ đôi; sửa được từng câu nhưng không gộp hay xoá được | `js/features/dictation-new.js` | 2 bên |
| M12 | Chép chính tả | Gõ thừa 11 từ vẫn "100% từ đúng" và câu được tính là đạt | `js/domain/dictation-engine.js:492` | 2 bên |
| M13 | Chép chính tả, Nói | Lần đầu dùng, Nhịp tải ngầm mô hình nhận dạng (260–460 MB) mà không nói; mất mạng thì chỉ báo "Lỗi nội bộ" hoặc "lỗi kỹ thuật" | `js/features/dictation-new.js` và phần phân tích bài Nói | 2 agent; đã biết NOI-5 |
| M14 | Chép chính tả | Dán địa chỉ YouTube khi mất Internet: báo "Bộ máy Nói & Viết không trả lời", sai nguyên nhân | `js/features/dictation-new.js:299` | 1 bên |
| M15 | Nghe & đọc | Menu "Luyện theo Part" bị chân trang che: Part 6–7, Part 1, Part 2 không bấm chuột được ở 1366×768 | `css/base.css:266` | 2 bên |
| M16 | Nghe & đọc | Cùng một đề 10 câu: menu ghi "~120 phút", phần Reading "3 phút", vào phòng thi lại là 4 câu trong 75 phút | – | 2 bên |
| M17 | Nghe & đọc | Đề tạo từ PDF không đóng gói được: "tên tệp không được phép" | `tools/lib/exam-pack.mjs:18` | 1 bên và đọc mã; đã biết LD-1 |
| M18 | Nghe & đọc | "Xuất gói" không tải tệp về, chỉ đưa một dòng lệnh; lệnh đó còn chỉ sai chỗ nhập gói | `js/features/practice.js:436` | 1 bên và đọc mã; đã biết LD-2 |
| M19 | Nghe & đọc | Phòng thi bằng bàn phím: phím A–D chọn xong nhảy câu mà không báo gì cho trình đọc màn hình; mũi tên không đổi đáp án mà đẩy con trỏ về tiêu đề | – | 2 bên; đã biết BP-5, BP-6 |
| M20 | Nghe & đọc | Máy trống không có đề, không nói lấy đề ở đâu; "Xem thử với dữ liệu mẫu" cũng không kèm đề nào | – | 1 bên; phiên đánh giá kiến trúc cũng nêu |
| M21 | Nói & Viết | Chưa cài bộ máy: hiện hướng dẫn cả Windows lẫn macOS trong một đoạn | – | 2 bên; đã biết NOI-7 |
| M22 | Nói | Micro bị chặn: bảo bấm "ổ khoá cạnh thanh địa chỉ", nhưng Nhịp mở bằng cửa sổ không có thanh địa chỉ | `js/features/sw-recorder.js:168` | 1 bên và đọc mã; đã biết NOI-6 |
| M23 | Nói | Đứt mạng khi đang tải giọng đọc: báo "tệp bị hỏng hoặc sai SHA-256"; mất mạng hẳn thì hiện cả chuỗi `urlopen error` | `engine/src/toeic_grader/tts/kokoro.py:785`, `:808` | 1 bên và đọc mã |
| M24 | Nói | Máy không có giọng tiếng Anh: màn hướng dẫn đã bật nhưng không hiện, không báo gì | `js/features/sw-speaking-practice.js:1303` và `:735` | 2 bên; một phần của NOI-2 |
| M25 | Nói | Bản ghi rất ồn: Nhịp chép ra câu người học không nói ("The hunter, the man who came in…"), chỉ tô 19/36 từ là chưa chắc, không báo bản ghi ồn, vẫn nhận xét "Giọng có thể đều đều" | `engine/src/toeic_grader/pipeline/evidence.py:406` | 2 bên thấy nhận xét sai; lời chép bịa chỉ thấy ở lần của phiên chính |
| M26 | Nói | Nhiều từ đầu lời chép có mốc dài 0 giây (11–19 từ cùng một mốc), bấm từ nào cũng phát cùng chỗ | – | 2 bên, **chưa chắc nguyên nhân**: có thể do micro giả bắt đầu giữa câu |

### P3

| Mã | Lỗi |
| --- | --- |
| M27 | Phòng luyện Nói và Viết tràn ngang khi cửa sổ hẹp hơn khoảng 600 px (thừa 262 và 241 px ở bề ngang 375 px); phóng to 200% trên laptop thì không bị. "Chọn kiểu giấy" ở sơ đồ thừa 7 px |
| M28 | Nhích mốc ±0,1 giây: khung đóng lại sau mỗi lần bấm |
| M29 | Ghi chép ở chế độ Đọc: nhấp đúp một từ thì nhảy sang Viết. Kéo chuột bôi đen thì tạo thẻ được |
| M30 | Sơ đồ tự gõ mang tiêu đề mẫu "Flowchart Part 7 — Quy trình đọc hiểu" |
| M31 | Bấm "Ghi vào sổ lỗi sai" lần hai vẫn báo "Đã ghi 3 lỗi" (dữ liệu không trùng) |
| M32 | Phụ đề sai mã chữ ("Iâ€™m") không được cảnh báo; bảng xem trước không theo mốc đã chỉnh lệch |
| M33 | Lời báo chung chung: tệp ảnh giả; máy không có micro vẫn bảo "cho phép trình duyệt dùng micro" |
| M34 | Đóng hộp "Nộp bài?" thì con trỏ về tiêu đề câu, không về nút Finish test (BP-12) |
| M35 | Thẻ tạo từ bài Part 6 lấy luôn câu có "(131) ___" làm ví dụ; khoá đáp án sai một dòng thì báo hai lần |
| M36 | Trang xem lại bài Nói hiện đường dẫn tệp trên máy khi chưa có mô hình âm vị |
| M37 | Mất micro giữa lúc nói: chữ "Đang ghi âm" kẹt lại sau hộp báo lỗi |
| M38 | Claude Code đăng nhập bằng API: lời báo tự mâu thuẫn, không chỉ sang "Tự rà rubric" (VIET-10) |
| M39 | Nhịp chạy lại sau khi tắt: bản ghi đang chờ không tự tải lên, phải bấm "Thử tải lại" |
| M40 | Thi thật ở phòng Viết chặn cả Ctrl A dù chữ chỉ nói Ctrl C, V, Z |
| M41 | Khôi phục nháp Viết không nói nháp ở câu nào; đồng hồ câu 8 về lại 30:00 |
| M42 | Trang đánh mốc video sinh lỗi 404 trong nhật ký sau khi chụp khung hình (việc chụp vẫn đúng) |
| M43 | `npm run check` không đạt trên Linux vì chính bài kiểm thử `tools/tests/v8-c2-speech.test.mjs`: `t.unref()` ở dòng 273 làm tiến trình thoát sớm, 5 bài bị huỷ. Bỏ dòng đó ở bản sao thì 12/12 đạt |

## 3. Giao diện và trải nghiệm

**Điểm chung làm tốt:** không có chữ nào dưới mức tương phản 4,5:1 qua 12 màn ở cả nền sáng và tối; màn chép và màn trắc nghiệm tập trung vào một việc; các trang trống đều có nút bước tiếp theo.

**Vấn đề lớn nhất là khó tìm thấy tính năng,** không phải hình thức.

| Mảng | Vấn đề, nặng nhất trước | Hướng sửa |
| --- | --- | --- |
| Lần đầu mở | Hai khối giới thiệu xếp chồng, việc học đầu tiên nằm dưới nếp gập | Máy trống chỉ giữ một khối với "Đặt mục tiêu" và một nút học thử ngắn |
| | Chữ khó hiểu: "Nếu–Thì", "Nhịp tối thiểu", "Điểm đầu vào" | Dùng lời thường, ẩn cho tới khi cần |
| | Chữ 10–11 px ở thanh dưới điện thoại và biểu đồ | Tối thiểu 12 px |
| Ghi chép | Trang trống vẫn bày 5 tab đều "0" và 3 bộ lọc | Ẩn cho tới khi có ghi chép |
| | Nhãn Part, chủ đề, thẻ chỉ có biểu tượng | Thêm chữ |
| Chép chính tả, shadowing | Không có lối vào (M6) | Thêm vào tab "Luyện" và gợi ý ở trang chủ |
| | "Đọc theo" chỉ hiện sau khi chép xong cả bài và nằm dưới nếp gập | Đưa nút Đọc theo vào từng câu, nhắc ngay ở trang trống |
| | Trang tạo bài dài dòng, hiện đường dẫn thư mục | Hai lựa chọn lớn: "Có tệp hoặc link" và "Lấy từ buổi học" |
| Nghe & đọc | Ba lối vào cho cùng việc đưa đề vào | Một nút "Thêm đề", rồi mới chọn cách |
| | "Thi thật" và "Luyện theo Part" không nói khác nhau chỗ nào | Thêm một dòng giải thích trên thẻ đề |
| | Câu nghe hiện bốn ô đáp án trống, dễ tưởng bị hỏng | Ghi "chỉ nghe, chọn A–D" |
| | Ở 375 px hàng tab cụt giữa chữ | Có dấu hiệu cuộn được |
| Nói & Viết | Hai khối "Thêm đề" chiếm màn đầu, đề đầu tiên phải cuộn khoảng 700 px mới thấy | Danh sách đề lên trên, gộp hai khối thành một nút |
| | Thông báo đen đè lên khu chọn tệp và hiện mã nội bộ (M10) | Đặt chỗ không che, có nút đóng, viết lại câu |
| | Chữ kỹ thuật: "bộ máy", "mốc", "FSRS", "Claude" | "Trình chấm trên máy", "điểm bắt đầu từng câu" |
| | "Làm bài" và "Luyện câu" khó phân biệt; "Xoá đề" sát nút chính | Giải thích một dòng; đưa "Xoá đề" vào menu |
| | Nút "Bắt đầu" mờ, lý do nằm ở khối khác | Đặt lý do cạnh nút |

**Gợi ý của taste-skill trái chuẩn dự án, chờ bạn quyết (không tính lỗi):** bớt đổ bóng ở nút chính; nâng nhãn điều hướng điện thoại; theo nền sáng/tối của hệ điều hành thay vì luôn mở nền sáng.

## 4. Đề xuất tính năng

- **Shadowing:** nói chồng lên bản gốc, lặp câu, đổi tốc độ, giữ bản ghi giữa các lần để so.
- **Đề mẫu cho người mới:** một nút "Thử đề mẫu" ở trang Đề & sách trống.
- **Ghi chép:** tự lưu nháp, và khi hai cửa sổ xung đột thì cho xem cả hai bản.
- **Chép chính tả:** xoá, gộp câu ở bước soát lời; nói rõ từ thừa có bị trừ hay không.
- **Phòng Nói, Viết:** một chỗ chung "Bài làm dở: n/m câu, làm tiếp hay bỏ".
- **Tải mô hình:** tiến độ thật và tải tiếp sau khi đứt mạng.

## 5. Phần đã chứng minh là chạy tốt

- Đề 100 câu, bài Part 5, 6, 7 và đề mẫu: điểm và Sổ lỗi sai khớp đếm tay từng câu.
- Hết giờ tự nộp, đóng trình duyệt 65 giây, tắt Nhịp 40 giây giữa lúc thi: không mất đáp án nào.
- Trọn đề Nói 11 câu chạy thật 10 phút 48 giây: giờ chuẩn bị và trả lời đúng ETS, đủ 11 bản ghi.
- Bài Viết: đóng tab sau khi gõ 0,3 giây hay tắt máy chủ, chữ vẫn còn. Đề Word kiểu Việt Nam nhận đủ 8 câu (lỗi VIET-2 cũ không còn gặp).
- Chấm chép chính tả khớp hướng dẫn ở 36 câu thử, trừ chuyện từ thừa (M12).
- 330 ghi chép: tìm và lọc dưới 0,3 giây.
- Mất Internet: đề thi làm trọn, 0 yêu cầu ra ngoài.

## 6. Độ phủ

### Kịch bản

| Mảng | Đạt | Có lỗi | Chưa chạy |
| --- | --- | --- | --- |
| Ghi chép | G2, G6 | G1, G3, G4, G5, G7, G8 | |
| Chép chính tả | C2, C3, C4 | C1, C5, C6 | |
| Shadowing | B4 | B1, B2 | B3 |
| Nghe & đọc | N2, N3, N6, N9 | N1, N4, N5, N7, N8 | |
| Nói | S2, S4, S8 | S1, S3, S5, S6, S7 | |
| Viết | V1, V2, V3, V4 | | V5 |
| Mạng | M2 (Nhịp bị tắt) | M1 (mất Internet), M3 (mạng chậm) | |

Mã M1–M3 ở bảng này là kịch bản mạng trong `README.md`, khác mã lỗi ở mục 2.

### Bấm nút

| Lượt | Màn hình | Nút khác nhau có phản hồi | Lỗi thật |
| --- | --- | --- | --- |
| Đủ, 1366 px, nền sáng | 44 | 1.823, quét lại thêm 203 ở 11 màn | 0 |
| Điện thoại, 375 px | 44 | 939 | Tràn ngang (M27) |
| Mất Internet | 44 | 991 | 0 |
| Nền tối | 44 | 986 | 0 |

- Hai mục "nút không còn khi mở lại màn hình" (Sổ lỗi sai ở trang Bài đã làm) là do script, nút đó đã phản hồi ở lượt khác.
- Lượt đủ có 31 mục script báo nhầm; đã sửa script và quét lại, cả 11 màn đều đạt.
- **Nút không bấm, có lý do:** đã bấm ở màn hình khác (4.235) hoặc cùng khuôn với nút đã bấm (371); đang bị tắt (30); ô chọn tệp, đã có kịch bản riêng (18); gọi YouTube hoặc cài trình tải (11); ô chỉ đọc hoặc chỉ có một lựa chọn (8); liên kết ngoài, chỉ kiểm địa chỉ.
- Bấm có phản hồi không có nghĩa là làm đúng việc; phần đúng hay sai nằm ở 43 kịch bản.

### Chưa kiểm và vì sao

- **B3** (đổi câu khi đang ghi): bị lỗi M4 chặn.
- **V5** (chấm bằng Claude): Claude trên máy thử đăng nhập kiểu API nên Nhịp không hiện nút chấm. Mới kiểm được lời báo.
- **Giờ thật:** V1 (58 phút) và phần cuối N4 dùng đồng hồ giả. S4, V2 chưa thử với mạng chậm.
- **Video và phụ đề YouTube, cài trên Windows và macOS, micro thật, trình đọc màn hình thật:** không làm được trên máy cloud, xem `tu-thu-tren-may.md`.
- **An toàn:** ngoài phạm vi theo yêu cầu.
- Kết quả về âm thanh dựa trên giọng tổng hợp và micro giả.

## 7. Đối chiếu

- **62 lỗi của đợt 16/12:** đợt này gặp lại 12 mục (LD-1, LD-2, BP-1 một phần, BP-5, BP-6, BP-12, NOI-2 một phần, NOI-5, NOI-6, NOI-7, TV-7 một phần, VIET-10). Các mục khác không được kiểm lại có chủ đích, nên không kết luận là đã hết.
- **Báo cáo kiến trúc** (nhánh `claude/danh-gia-kien-truc-doi-thu`): cùng kết luận người mới không có gì để làm (M20). Nhánh đó đã gỡ bộ 400 từ có sẵn, nên khi gộp vào, máy trống còn ít thứ để học hơn bản đã thử ở đây. Các phát hiện khác của báo cáo đó chưa được kiểm lại trong đợt này.

## 8. Ghi chú về cách làm

- Một lần, agent bấm "Dùng video này" với một địa chỉ YouTube khi đang giả lập mất mạng, trái quy định ở `docs/agent/noi-viet.md`. Yêu cầu trả lỗi 502 và không lấy được gì; không chắc `yt-dlp` đã chạy hay chưa. Sau đó đường gọi này bị chặn. Trước đó, lúc dò môi trường, phiên chính cũng chạy `yt-dlp` một lần; YouTube từ chối và không tải được gì.
- Lúc dò môi trường, `node tools/server.mjs --help` mở nhầm máy chủ thật trên `du-lieu/` mặc định của máy cloud. Đã tắt ngay, không đọc thư mục đó. Mọi phép thử sau dùng bản sao với `--data` riêng.
- Chạy lại lượt bấm nút trước mỗi bản phát hành: xem phần đầu `tools/nut-bam-e2e.py`; tự kiểm script bằng `--tu-kiem`.
