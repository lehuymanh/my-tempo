# Giai đoạn W: luyện và chấm TOEIC Writing

Trạng thái: **đã duyệt** (2/12/2026): làm W0–W7. Quyết định: A = chế độ API (giữ cả MCP), B = thêm `pypdf`,
C = điểm 0–200 là khoảng ước tính như Speaking, D = chặn phím tắt như đề thật, E = làm W7.
Tiến độ (3/12/2026): W0–W7 xong phần code và test. Còn chờ bạn thử: chấm qua API với key thật, và
thêm đề từ một video YouTube thật.

## 1. Mục tiêu

- Làm bài Writing trong app với màn hình, thời gian và luật chuyển câu giống bài thi thật trên máy.
- Thêm đề bằng cách gửi file PDF hoặc Word, hoặc dán ảnh đề.
- Gửi bài cho Claude chấm theo thang chấm của ETS, xem điểm và nhận xét ngay trong app.

## 2. Đề thi thật (nguồn chính thức)

Nguồn: ETS Global, *TOEIC Tests – Listening, Speaking, Reading and Writing, Examinee Handbook* (bản PDF ghi ở
SPEC, tr. 38–46). Video bạn gửi ("TOEIC WRITING | TEST 1", 58 phút) chép lại đúng giao diện này.

| Câu | Dạng | Thời gian | Được cho | Chấm theo | Thang |
|---|---|---|---|---|---|
| 1–5 | Viết **một** câu theo tranh | **8 phút chung** cho cả 5 câu | 1 tranh + 2 từ/cụm từ (được đổi dạng từ, đổi thứ tự) | ngữ pháp; câu có khớp với tranh không | 0–3 |
| 6–7 | Trả lời email | **10 phút mỗi câu** (gồm cả thời gian đọc) | 1 email + yêu cầu, ví dụ "make at least TWO requests for information" | chất lượng và độ đa dạng của câu; từ vựng; bố cục | 0–4 |
| 8 | Bài luận nêu ý kiến | **30 phút** | 1 câu hỏi; hướng dẫn ghi "Typically, an effective essay will contain a minimum of 300 words" | ý kiến có lý do/ví dụ; ngữ pháp; từ vựng; bố cục | 0–5 |

Thời gian tính giờ là 58 phút; handbook ghi cả phần Writing là 60 phút (gồm các màn hướng dẫn). Điểm Writing
thang 0–200.

**Luật thao tác** (theo handbook):
- Câu 1–5 dùng chung 8 phút, đi qua lại được bằng **Back** và **Next**. Chỉ câu 5 có nút **Complete and Go to
  Next**. Hết 8 phút thì tự sang câu 6.
- Câu 6, 7, 8 tính giờ riêng từng câu. Bấm **Complete and Go to Next** (câu 8: **Complete and End Writing
  Test**) thì hiện cảnh báo rằng sẽ không quay lại được. Hết giờ thì tự sang câu sau. Đã sang câu sau thì không
  quay lại câu trước.
- Đồng hồ nằm ở góc trên bên phải và đếm thời gian còn lại; bấm vào thì ẩn, bấm biểu tượng đồng hồ thì hiện lại.
- Ô soạn thảo có các nút **Copy, Cut, Paste, Undo, Redo**. Số từ hiện ở góc trên bên phải ô. **Phím tắt bàn
  phím bị tắt.** Mỗi câu có công cụ riêng, không chép được chữ từ câu này sang câu khác.
- Hết câu 8: ba màn kết thúc, rồi hỏi có cho ETS dùng bài viết hay không (app bỏ màn này).

**Bố cục từng màn** (đối chiếu với video):
- Thanh trên: tên bài, "Question N of 8", ô giờ (có nút "Hide time"), các nút Continue / Back / Next.
- Câu 1–5: dòng Directions, tranh ở giữa, hai từ dưới tranh ("to / whiteboard"), thanh công cụ, ô soạn.
- Câu 6–7: dòng "Directions: Read the e-mail below.", email (From / To / Subject / Sent / nội dung), dòng yêu cầu,
  rồi thanh công cụ và ô soạn.
- Câu 8: chia hai cột, đề bên trái, thanh công cụ và ô soạn bên phải.
- Trước mỗi phần có màn Directions kèm ví dụ và nút Continue.

Thang chấm chi tiết từng mức (3/2/1/0, 4…0, 5…0) có nguyên văn trong handbook. App lưu thành file rubric giống
phần Speaking.

## 3. Thiết kế

### 3.1 Gói đề Writing
- Thư mục `exams/<tên>/` gồm `writing.json` và các ảnh tranh câu 1–5.
- Câu 1–5: `{image, words: [a, b]}`. Câu 6–7: `{email: {from, to, subject, sent, body}, task}`. Câu 8:
  `{question}`.
- Có bộ kiểm tra như gói đề Speaking: đủ 8 câu, câu 1–5 mỗi câu đúng 2 từ, ảnh tồn tại.
- Kèm một đề mẫu tự soạn, giống `mock-001`.

### 3.2 Thêm đề từ PDF, Word hoặc ảnh
Màn **Thêm đề Writing** nhận cả ba loại:
- **Word (.docx):** đọc chữ và ảnh bằng thư viện chuẩn của Python (file .docx là một file zip chứa XML), không
  cần cài thêm gì.
- **PDF:** cần thư viện đọc chữ và ảnh nhúng. Đề xuất `pypdf` (BSD-3, thuần Python). Không dùng PyMuPDF vì là
  AGPL. Xem câu B.
- **Dán ảnh** (Ctrl+V) hoặc kéo ảnh vào: mỗi ảnh là một trang đề.

Sau đó app chia đề vào 8 câu theo một trong hai cách:
- **Claude chia (mặc định):** tool MCP mới `get_writing_sources` đưa chữ và ảnh cho Claude. Claude điền từng câu
  qua `save_writing_exam`: hai từ của câu 1–5, email, câu hỏi câu 8, và ảnh nào thuộc câu nào. Cách này giống
  cách Claude đang điền chữ đề cho đề video (`save_exam_texts`).
- **Tự đoán (bản nháp):** với PDF/Word có chữ rõ ràng, app tìm các mốc "Question 1…", "From:/To:/Subject:",
  "/" giữa hai từ.

Cuối cùng là màn **Xem & sửa đề Writing**: 8 tab, sửa được mọi ô. Có công cụ khoanh vùng để cắt tranh ra khỏi
ảnh chụp cả trang (dùng lại công cụ kéo khung đang có ở màn đánh dấu video).

### 3.3 Màn làm bài
- Dùng chung khung 16:9 của màn thi Speaking mới, các thành phần theo đúng bố cục ở mục 2: thanh trên, ô giờ
  ẩn/hiện được, nút Back/Next/Complete, cảnh báo khi chuyển câu, màn Directions trước mỗi phần.
- Ô soạn: tắt kiểm tra chính tả, tự sửa và gợi ý của trình duyệt. Thanh công cụ Copy/Cut/Paste/Undo/Redo chỉ
  tác dụng trong câu đang làm. Đếm từ ở góc trên bên phải. Chặn phím tắt như đề thật (xem câu D).
- Bài làm tự lưu lên server vài giây một lần và mỗi khi chuyển câu, nên lỡ tắt trình duyệt không mất bài.
- Màn bắt đầu bằng tiếng Việt (như Speaking); hết bài có màn kết thúc rồi sang trang xem lại.
- Test e2e có tham số rút ngắn thời gian, giống test của Speaking.

### 3.4 Chấm
- **Bằng chứng app tự đo:** số từ, số câu; câu 1–5 có dùng đủ hai từ không (chấp nhận đổi dạng từ) và có đúng
  một câu không; câu 8 đủ 300 từ chưa; thời gian gõ của từng câu.
- **Claude chấm** theo thang ETS từng câu (0–3 / 0–4 / 0–5). Claude xem cả tranh để chấm "khớp với tranh". Mỗi câu
  có nhận xét bằng tiếng Việt, câu sửa lại và bài mẫu.
- **Trang xem lại:** đề và bài làm từng câu, điểm, nhận xét, lỗi được tô màu, bài mẫu. Thêm vào danh sách "Bài đã
  làm" chung với Speaking.
- **Điểm 0–200:** ETS không công bố cách đổi từ điểm từng câu sang 0–200. App chỉ đưa ra *khoảng ước tính*, như
  phần Speaking. Đây là mục "hàm quy đổi điểm" trong SPEC §14.1, xem câu C.

### 3.5 Gửi bài cho Claude chấm ngay trong app
Hiện app chấm qua Claude Desktop (MCP): mở Claude, nhắn "chấm bài", Claude tự lấy bài qua tool. Để làm mọi thứ
trong giao diện app, có hai hướng (câu A):
1. **Giữ MCP.** Nút "Chấm bằng Claude" chép sẵn lời nhắn và nhắc mở Claude Desktop. Không tốn thêm tiền, dùng
   gói Claude bạn đang có, nhưng vẫn phải sang cửa sổ Claude.
2. **Thêm chế độ API** (SPEC §1 đã dự tính): nút "Chấm" trong app gọi thẳng Claude Messages API (SDK `anthropic`
   chính thức, API key cất trong Windows Credential Manager qua `keyring`). Kết quả hiện ngay trong app, cho cả
   Writing lẫn Speaking.
   - Cần API key Anthropic và tính phí theo token.
   - Bài viết, ảnh đề và bằng chứng bài nói (chữ và số, không có tiếng) được gửi lên Anthropic; màn hình phải ghi
     rõ điều này (SPEC §14.2).

## 4. Các bước (mỗi bước chạy test, cập nhật README/CHANGELOG, và LICENSES nếu thêm thư viện)

| Bước | Việc |
|---|---|
| W0 | Định dạng gói đề Writing, bộ kiểm tra, rubric ETS, đề mẫu tự soạn |
| W1 | Màn làm bài: thời gian, luật chuyển câu, ô soạn và công cụ, tự lưu, màn Directions và màn kết thúc |
| W2 | Trang xem lại Writing và bằng chứng app tự đo |
| W3 | Chấm qua MCP: tool lấy bài, ghi điểm và nhận xét, tổng kết; khoảng điểm ước tính (sau câu C) |
| W4 | Thêm đề từ Word và ảnh dán; Claude chia đề qua MCP; màn Xem & sửa đề Writing có công cụ cắt tranh |
| W5 | Thêm đề từ PDF (sau câu B) |
| W6 | Chế độ API: nút "Chấm" trong app cho Writing và Speaking (nếu chọn hướng 2 ở câu A) |
| W7 | (tùy chọn) Nhập đề Writing từ video YouTube như video bạn gửi: lấy khung hình từng câu, Claude đọc chữ và tách tranh |

## 5. Cần bạn quyết

- **A. Chấm trong app:** ~~hướng 1 hay hướng 2?~~ Bạn chọn **hướng 2, thêm chế độ API** (2/12). MCP qua Claude
  Desktop vẫn giữ nguyên làm cách chấm không tốn phí. Bước W6 cần thêm hai thư viện `anthropic` (SDK chính thức,
  MIT) và `keyring` (MIT); sẽ ghi vào LICENSES.
- **B. PDF:** thêm `pypdf` (BSD-3) để đọc chữ và ảnh trong PDF? Nếu chưa, bước đầu chỉ nhận Word và ảnh.
- **C. Điểm 0–200 của Writing:** dùng cách ước tính khoảng giống Speaking (có ghi rõ chỉ là ước tính), hay chỉ hiện
  điểm từng câu theo thang ETS?
- **D. Phím tắt trong ô soạn:** chặn như đề thật (chỉ dùng nút Copy/Cut/Paste/Undo/Redo), hay cho dùng Ctrl+C/V/Z?
- **E.** Có làm bước W7 (nhập đề từ video Writing trên YouTube) không?
