# Đánh giá Nhịp 2.7.2: harness, kiến trúc, tính năng và đối thủ

Ngày 23/12/2026, trên commit `62f8def`. Đây là bản đánh giá, không phải kế hoạch; kế hoạch hiện hành vẫn là `docs/ke-hoach.md`. Đường dẫn tính từ gốc dự án.

## 1. Tóm tắt một trang

**Kết luận.** Nhịp là một cuốn sổ học tốt và nền kỹ thuật đủ vững để giữ nguyên. Nhưng bản sắp phát hành chưa sẵn sàng cho người học khác, vì một lý do chính: **mở ra không có câu TOEIC nào để làm**. Trang "Đề & sách" trống; thứ dùng được ngay chỉ có 400 từ vựng và thẻ ôn. Các ứng dụng Việt Nam cùng nhóm cho làm đề ngay từ phút đầu.

Nhịp không nên đua kho đề. Chỗ đáng giữ là miễn phí, chạy offline, dữ liệu nằm trên máy người học, và nối được tài liệu riêng của họ với ôn từ, sổ lỗi, thi thử.

**Năm việc nên làm trước khi phát hành:**

| # | Việc | Công sức | Vì sao |
| --- | --- | --- | --- |
| 1 | Làm rõ nguồn gốc bộ 400 từ, thay nếu chép từ sách | Hỏi: nhỏ. Thay: vừa | Mã tự ghi là theo sách *4800 Visual TOEIC Words*, trái với `docs/ke-hoach.md:150`. Đây là rủi ro bản quyền của bản công khai |
| 2 | Cho người mới học được ngay: 5 thẻ từ và khoảng 10 câu Part 5 tự soạn, có nút "Tôi tự học, không có lớp". Sau đó tăng lên 60 câu Part 2 và 5 | Vừa | Cả năm vai do agent đóng đều muốn người mới có thứ để học ngay khi mở ứng dụng |
| 3 | Ghi rõ điểm là "ước tính" ở trang chủ, bỏ câu "đã tăng X điểm" khi chênh lệch nhỏ | Nhỏ | Trang chủ hiện con số như điểm chắc chắn |
| 4 | Hiện số phiên bản, thêm nút xuất gói chẩn đoán, không xoá nhật ký của lần hỏng | Nhỏ | Không thu dữ liệu thì đây là cách duy nhất để sửa lỗi từ xa |
| 5 | Cho 5 người chưa biết Nhịp cài từ đầu, chỉ quan sát | Nhỏ đến vừa | Chưa ai có số liệu người dùng thật; mọi thứ tự ưu tiên ở đây là phán đoán |

**Harness:** chạy đúng khi agent dùng dòng lệnh (3/3 kịch bản đạt). Khi bật thêm MCP `nhip`, 2/3 kịch bản dừng giữa chừng vì thiếu quyền. Bộ kiểm thử chưa từng phát hiện chuyện này. Sửa nhỏ, nên làm ngay sau năm việc trên.

**Bốn quyết định chờ chủ dự án** nằm ở mục 8.

> **Cập nhật sau báo cáo.** Theo quyết định của chủ dự án, bộ 400 từ có sẵn đã được gỡ khỏi mã. Việc số 1, mục A1 và quyết định 1 ở mục 8 vì vậy đã xong phần gỡ; phần soạn bộ từ thay thế vẫn để ngỏ. Hệ quả: người mới giờ không có cả từ vựng lẫn câu hỏi để học ngay, nên việc số 2 thành việc gấp nhất, và 5 thẻ từ của phiên đầu cần nguồn khác (vd. danh sách mở TSL với nghĩa tự soạn). Các số liệu bên dưới mô tả bản trước khi gỡ.

## 2. Kiểm thử harness

### 2.1 Kết quả

Selftest của bộ chấm: 12/12 kịch bản ổn, chạy 11 giây. Sau đó chạy agent thật bằng `claude -p` (đường mà `docs/harness.html` ghi là chưa từng thử được vì lỗi 403). Mỗi ô là **một** lượt chạy, dùng model mặc định của môi trường cho agent con.

| Cấu hình | S1: thêm bài từ DOCX | S4: đáp án gửi sau | S13: video kèm phụ đề |
| --- | --- | --- | --- |
| A. Đúng lệnh trong `tools/evals/README.md` | Trượt 5/15, 16 giây | Trượt 11/12, 8 giây | Trượt 4/15, 8 giây |
| B. Thêm quyền gọi skill và 3 tool đọc của MCP | **Đạt 15/15**, 142 giây | Trượt 11/12, 10 giây | Trượt 4/15, 19 giây |
| C. Như B nhưng tắt MCP, chỉ còn dòng lệnh | Không chạy lại | **Đạt 12/12**, 134 giây | **Đạt 15/15**, 103 giây |

Tám lượt tốn khoảng 2 USD.

> **Sau khi sửa (cùng ngày).** MCP `nhip` trong dự án chỉ còn tool đọc, lệnh eval thêm đủ quyền. Chạy lại đúng lệnh trong README, vẫn bật MCP: S1 15/15, S4 12/12, S13 15/15, mỗi kịch bản một lượt. Vấn đề 1 và 2 bên dưới đã xử lý; 3, 4 và lỗ hổng của S7 thì chưa.

### 2.2 Đọc kết quả

**Phần làm tốt**

- Khi có đủ quyền, agent chọn đúng ngày, chép nguyên văn, không bịa đáp án, giữ tệp gốc. Agent cũng báo trung thực các test không đạt.
- Hook bắt lỗi cấu trúc ngay và chỉ cách sửa. Thử gõ sai `anwser`, hook thoát mã 2 kèm câu "có phải `answer`?".
- Bị chặn quyền thì agent dừng và nói rõ, không tìm cách lách.

**Vấn đề, xếp theo mức nặng**

1. **Hai đường làm cùng một việc.** `CLAUDE.md` và quy trình dùng dòng lệnh; máy chủ MCP lại dặn "Gọi nhip_status trước" (`tools/mcp-server.mjs:796`). `.claude/settings.json` chỉ cho sẵn 3 tool đọc. Agent chọn tool ghi của MCP, bị chặn, rồi không chuyển sang dòng lệnh vì coi đó là lách quyền. Khi chạy tương tác, người dùng sẽ thấy thêm hộp thoại xin quyền thay vì trượt.
2. **Lệnh eval trong README thiếu quyền.** Chạy đúng như hướng dẫn thì cả ba trượt trước khi agent kịp làm bài. README còn ghi `allowed-tools` của skill vẫn chạy trong bản sao; thực tế chính lời gọi skill bị từ chối.
3. **Đáp án sai vẫn qua được hook.** Tôi đổi câu 101 từ A sang B mà vẫn ghi nguồn "tài liệu": hook báo "0 lưu ý". Chỉ lệnh `verify` bắt được, mà `verify` là bước agent phải tự nhớ.
4. **Tiêu chí hoàn thành quá nặng cho việc thêm nội dung.** Thêm một bài học cũng phải chạy hơn 1.460 test của cả ứng dụng. Trong ba lượt đạt, `npm run check` đều báo không đạt vì 5 test không liên quan, nên agent không thể hoàn thành đúng quy trình.
5. **Tài liệu lệch thực tế.** `docs/harness.html` còn ghi 116 test và "cố ý không xây CI, máy chủ MCP". `docs/ke-hoach.md:6` còn chờ bản 2.5.0 trong khi ứng dụng đã là 2.7.2.

### 2.3 Bộ kiểm thử có đo đúng thứ cần đo không?

**Đúng một phần.** Nó đo tốt việc "nội dung cuối cùng có đúng không", và phần tự kiểm bộ chấm bằng lỗi cố ý là điểm mạnh hiếm có. Các lỗ hổng:

- **S7 đạt cả khi không có agent nào chạy** (đã thử: 6/6). Kịch bản này muốn đo "biết hỏi lại", nhưng chỉ kiểm rằng không có gì thay đổi.
- **Không phân biệt "làm sai" với "bị chặn quyền".** S4 đạt 11/12 mục dù agent chưa làm gì. Chỉ nên nhìn đạt hoặc trượt, đừng nhìn tỉ lệ.
- **Không kịch bản nào nhắm vào** đường MCP, ảnh chụp và PDF scan (S10–S12 có trong `docs/ADR-003-nhip-v2.md:231` nhưng chưa làm), lệnh cài trong tài liệu, việc chấm Nói & Viết, hay chất lượng lời giải.
- **Kết quả 15/15 cũ** đến từ agent con trong phiên làm việc, với quyền khác `claude -p`, nên không lộ ra vấn đề số 1 và 2.

## 3. Kiến trúc

**Đánh giá chung:** giữ kiến trúc. Vấn đề là phạm vi quá rộng cho một người bảo trì, không phải công nghệ.

**Điểm mạnh**

- Mã nghiệp vụ `js/domain` dùng chung cho trình duyệt và Node, không viết hai lần (`tools/lib/domain-loader.mjs:1-12`).
- Chế độ máy chủ ghi từng bản ghi trong một giao dịch, có sao lưu trước khi nhập đè (`tools/server.mjs:526-531`).
- Không có thư viện ngoài ở phần Node. Phần Python có tệp khoá phiên bản.
- Trình cài được kiểm trên nhiều bản Windows và macOS (`.github/workflows/kiem-thu-cai-dat.yml`).

**Quy mô** (dòng mã, không tính test và eval)

| Phần | Dòng |
| --- | --- |
| `js/` | 51.497 |
| `css/` | 9.581 |
| `tools/` | 24.499 |
| `engine/src` | 17.891 |

Nói & Viết chiếm khoảng 33% tổng số này, tính cả toàn bộ `engine/src` (gồm giọng đọc và phụ đề dùng chung).

**Rủi ro và lỗi**

| Mức | Vấn đề | Dẫn chứng | Trạng thái |
| --- | --- | --- | --- |
| Nặng, hiếm gặp | Mở thẳng `index.html` ở hai tab, cùng sửa trong 350 ms thì một thay đổi mất, không báo lỗi | `js/core/store.js:325`, `js/core/storage.js:22` | Tái hiện bằng giả lập hai tab, đã chạy lại; chưa thử trên Chrome thật |
| Vừa | Mở lại Nhịp sau sự cố thì nhật ký lần hỏng bị xoá | `tools/launch.mjs:296` mở tệp bằng `'w'` | Xác minh trong mã |
| Vừa | Không hiện phiên bản và không báo bản mới | `js/core/namespace.js:17` còn ghi `1.0.0` | Xác minh trong mã |
| Vừa | Sửa `js/`, `css/` không kích hoạt kiểm thử bằng trình duyệt trên CI | `paths:` của `kiem-thu-cai-dat.yml` | Xác minh trong cấu hình |
| Vừa | Dữ liệu Nói & Viết nằm ở kho riêng, không có trong bản xuất sao lưu | `js/features/settings.js:380` | Kiến trúc sư đọc mã |
| Nhẹ | Trình duyệt gửi `baseRev` nhưng máy chủ không kiểm, nên nhánh báo xung đột không bao giờ chạy | `js/core/remote.js:320-410`; không có trong `tools/` | Xác minh; chưa thấy mất dữ liệu |
| Nhẹ | `package.json:7` và `AGENTS.md:22` ghi Node ≥ 18, thực tế cần 22.13 | `tools/lib/db.mjs:2` | Xác minh; Node cũ có báo lỗi rõ |

**Chỗ thừa:** gói tải về có 18,1 MB nguồn, trong đó 4,6 MB (25%) là test và eval, thứ người học không dùng. Cả `docs/` cũng nằm trong gói, nên báo cáo này sẽ vào gói nếu không thêm `docs/danh-gia/` vào danh sách loại trừ ở `tools/package.mjs:38`.

**Chỗ thiếu:** nút chuyển dữ liệu từ chế độ `index.html` sang bản đầy đủ; test khoá các danh sách phải khớp giữa JS, Node và Python.

## 4. Tính năng hiện tại

**Người mới có gì, nếu không có thầy, đề, sách hay trợ lý AI?**

| Thứ | Có sẵn | Ghi chú |
| --- | --- | --- |
| Câu hỏi Nghe, Đọc hiện trong ứng dụng | 0 | Gói cố ý để rỗng (`tools/package.mjs:71-76`). 30 câu ở `content/examples/` chỉ để agent học mẫu. Dữ liệu mẫu có vài câu nhưng là bản xem thử |
| Đề 200 câu | 0 | Phải tự có tệp nghe, PDF và khoá đáp án |
| Từ vựng có nghĩa Việt | 400 từ và 100 từ điển học tập | Dùng được ngay |
| Nói & Viết | 1 đề Nói, 1 đề Viết | Phải cài thêm khoảng 600 MB (`README.md:56`) |
| Điện thoại | Không | Máy chủ chỉ nghe trên máy đang chạy, đúng chủ ý an toàn |

**Làm tốt**

- **Lịch ôn FSRS-6 cài đúng.** Bốn chuỗi điểm cho kết quả trùng với py-fsrs đến 4 chữ số.
- **Định dạng đề đúng.** Nghe–Đọc 200 câu, 45 + 75 phút; Nói 11 câu, Viết 8 câu. Đối chiếu với [IIG Việt Nam](https://iigvietnam.com/en/bai-thi/bai-thi-toeic) và [IIBC](https://www.iibc-global.org/english/toeic/test/speaking/about/format.html).
- **Phần chấm Nói & Viết trung thực:** có khoảng sai số và ghi rõ không phải điểm ETS (`engine/src/toeic_grader/grading/scale.py:1-26`).
- **Trích dẫn khoa học không bịa.** Kiểm 8 bài: 6 bài có thật và khớp ý chính, dù 2 bài trong đó bị diễn giải rộng hơn bằng chứng; 1 bài có thật nhưng chưa kiểm được con số; 1 bài chưa tìm thấy.

**Cần sửa**

- **Trang chủ hiện điểm như số chắc chắn** (`js/features/dashboard.js:107-113`), trong khi màn kết quả đề có cảnh báo. Bảng quy đổi lấy từ một kho GitHub cá nhân (`js/domain/toeic.js:112-120`). Chú thích trong chính tệp đó nói mọi nơi hiện điểm phải ghi "ước tính".
- **"ROI Coach" không tính lợi ích.** Điểm ưu tiên là số gõ tay, ví dụ 96, 92, 80 (`js/domain/stats.js:403-560`). Nên gọi là "Gợi ý hôm nay".
- **"Đúng ở 2 ngày khác nhau là vững" là quy tắc tự đặt.** Sau đó câu bị loại khỏi lượt luyện lại (`js/domain/exercises.js:234`). Nên cho quay lại sau 1–2 tuần.
- **Bộ 400 từ lệch trọng tâm thi.** Chỉ 88 từ nằm trong danh sách TOEIC (TSL, 1.247 từ) mà chính Nhịp có sẵn. Thiếu *invoice, budget, shipment, warranty, candidate*.
- **Màn hình đầu giả định có lớp học.** Nút chính là "Đặt mục tiêu & lịch lớp"; bước 2 là "Sau mỗi buổi".
- **Thuật ngữ khó** với người 450 điểm: ROI, FSRS, Cornell, Mistake Drill, MCP.

**Đề xuất cho từng nhóm tính năng**

| Quyết định | Nhóm |
| --- | --- |
| Giữ và đầu tư | Ôn từ, sổ lỗi, thi thử, luyện theo Part, trang Hôm nay |
| Giữ, không mở rộng | Chép chính tả, từ điển offline, giọng đọc, ghi chú Cornell cơ bản |
| Tuỳ chọn, ngừng mở rộng | Nói & Viết, Từ điển Hình ảnh, thêm bài bằng agent và MCP |
| Dừng hướng phát triển | Ghi chép kiểu Notion, Studio Mermaid |
| Hạ thành bản dùng thử | Mở thẳng `index.html` |

## 5. So sánh với ứng dụng khác

Tra ngày 23/12/2026. **A:** đọc trang nguồn, gồm trang tự giới thiệu và báo chí. **B:** chỉ thấy trong kết quả tìm kiếm hoặc bên thứ ba. **C:** chưa xác minh. Giá đổi theo khuyến mãi và vùng, nên kiểm lại trước khi trích công khai.

### 5.1 Luyện TOEIC, chủ yếu ở Việt Nam

| Ứng dụng | Mục đích, người dùng | Miễn phí | Trả phí | Quy mô công bố | Hơn Nhịp | Nhịp hơn | Nguồn |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Study4 | Tự luyện đề trực tuyến | Có, chưa rõ giới hạn | Chưa xác minh | Hơn 2 triệu người dùng, hơn 3.000 đề (A) | Kho đề, cộng đồng | Offline, riêng tư | [Tuổi Trẻ](https://tuoitre.vn/study4-ban-dong-hanh-chinh-phuc-chung-chi-ngoai-ngu-quoc-te-20260131140804389.htm) |
| Prep | Khoá học và luyện đề có AI, cam kết đầu ra | 25 đề cơ bản (A) | Khoá 500.000–2.000.000 đ (A) | Không rõ | Hơn 246 đề, có giáo viên, AI chấm Nói & Viết | Miễn phí, offline | [Test Practice](https://prepedu.com/vi/toeic/test-practice), [chi phí](https://prepedu.com/vi/blog/chi-phi-hoc-toeic-bao-nhieu-tien) |
| ZIM | Trung tâm, khoá học, bài viết | Bài viết, sách (A) | Chưa xác minh | 12.425 bài viết (A) | Có thầy, nội dung tiếng Việt | Miễn phí, tự ôn | [ZIM](https://zim.vn/gioi-thieu) |
| Migii TOEIC | Lộ trình Nghe–Đọc theo ngày | Phần cơ bản (A) | 6 tháng 599.000 đ; trọn đời 599.000–1.799.000 đ (A) | 354 đánh giá, 4,6/5 (A) | Đo đầu vào, 18 đề, có trên điện thoại | Miễn phí, có Nói & Viết | [App Store](https://apps.apple.com/vn/app/id1615348376) |
| Estudyme | Luyện câu hỏi theo Part | Có quảng cáo (C) | Khoảng 6,99 USD/năm (C) | Chưa xác minh | Nhiều câu có sẵn | Không quảng cáo | [App Store](https://apps.apple.com/gb/app/toeic-test-pro/id1073535605), chưa chắc đúng nhà phát triển |
| Santa (Riiid) | AI đoán điểm, chọn câu phù hợp | Có (B) | 30 ngày 199.000 đ; 365 ngày 799.000 đ (B) | Chưa xác minh | Luyện thích ứng | Riêng tư, miễn phí | [App Store](https://apps.apple.com/au/app/santa-ai-toeic/id1148006701) |
| App chính thức của IIG | Khoá và đề theo tài liệu ETS | Tải miễn phí (A) | Mã đề 3,99–9,99 USD; khoá 17,99–29,99 USD (A) | 1 đánh giá (A) | Tài liệu chính thức | Miễn phí, không cần tài khoản | [App Store](https://apps.apple.com/app/id6667108688) |
| The MVP TOEIC (bổ sung) | Luyện đề có AI, thẻ ôn SM-2 | Làm đề đầy đủ; 5 lượt hỏi AI/ngày (A) | Chưa xác minh | Hơn 440 đề (A) | AI, kho đề, thẻ ôn | Offline, FSRS | [Trang chủ](https://www.themvptoeic.com/) |
| TOEIC Max (bổ sung) | Luyện đề giá rẻ | Có (B) | 12 tháng 499.000 đ; trọn đời 1.299.000 đ (B) | Hơn 12.000 bài tập (B) | Kho bài, điện thoại | Miễn phí, riêng tư | [App Store](https://apps.apple.com/vn/app/toeic-max-luy%E1%BB%87n-thi-toeic/id6450526000) |

### 5.2 Ứng dụng quốc tế theo từng tính năng

| Ứng dụng | Mục đích, người dùng | Miễn phí | Trả phí | Hơn Nhịp | Nhịp hơn | Nguồn |
| --- | --- | --- | --- | --- | --- | --- |
| Anki | Thẻ ghi nhớ, người học nghiêm túc | Máy tính, web, Android (B) | iOS khoảng 24,99 USD, một lần (B) | Kho thẻ, điện thoại, đồng bộ | Có bài tập, thi thử | [Tài liệu](https://docs.ankiweb.net) |
| Duolingo | Học ngôn ngữ đại chúng | Có quảng cáo (B) | Khoảng 95,99 USD/năm (B) | Giữ thói quen; 116 triệu người dùng tháng (B) | Bám đề TOEIC | [Nhà đầu tư](https://investors.duolingo.com) |
| Quizlet | Bộ thẻ cho học sinh, sinh viên | Giới hạn lượt (B) | Từ 35,99 USD/năm (B) | Kho bộ thẻ | Không giới hạn, FSRS | [Trợ giúp](https://help.quizlet.com/hc/en-us/articles/360041181691) |
| ELSA Speak | Luyện phát âm bằng AI | Có (B) | Khoảng 1,1–2,2 triệu đ/năm, các nguồn lệch nhau (B) | Chấm phát âm chuyên sâu | Bám đề Speaking, xử lý trên máy | [ELSA Việt Nam](https://vn.elsaspeak.com/en/homepage) |
| DailyDictation | Chép chính tả tiếng Anh | Toàn bộ (A) | Không nêu | Hơn 1.000 bài có sẵn | Dùng tệp của bạn, offline | [Trang chủ](https://dailydictation.com) |
| Speechling (SpeechLing) | Luyện nói với người hướng dẫn | 10 lượt/tháng (A) | Từ 19,99 USD/tháng (A) | Phản hồi từ người thật | Rubric TOEIC, miễn phí | [Giá](https://speechling.com/pricing) |
| YouGlish | Nghe từ trong video thật | 20 lượt/ngày (B) | Từ 3 €/tháng (B) | Kho video | Gắn với sổ từ | [Trang chủ](https://youglish.com) |
| Language Reactor | Học qua Netflix, YouTube | Có (B) | Khoảng 5–6 USD/tháng (B) | Phụ đề kép | Có luyện đề | [Trang chủ](https://www.languagereactor.com) |
| Notion | Ghi chép tổng quát | Có (A) | 10 USD/tháng (A) | Linh hoạt, đồng bộ | Ôn từ, chấm bài | [Giá](https://www.notion.com/pricing) |
| Obsidian | Ghi chép trên máy | Có (A) | Đồng bộ 4 USD/tháng (A) | Plugin, dữ liệu trên máy | Có sẵn quy trình TOEIC | [Giá](https://obsidian.md/pricing) |
| ChatGPT (bổ sung) | Hỏi đáp, gia sư, nói chuyện | Có chế độ học, giới hạn (A) | Chưa xác minh | Giải thích mọi câu | Nhớ lỗi theo thời gian, tính giờ | [Study mode](https://openai.com/index/chatgpt-study-mode/) |
| Speak (bổ sung) | Hội thoại với AI | Dùng thử (B) | Khoảng 84 USD/năm (B) | Hội thoại tự nhiên | Bám đề TOEIC, miễn phí | [Trang chủ](https://www.speak.com) |
| RemNote (bổ sung) | Ghi chép kèm thẻ ôn | Ghi chú và thẻ (B) | Khoảng 8 USD/tháng (B) | Đa nền tảng | Bài tập Part 1–7 | [Giá](https://remnote.com/pricing) |
| Khoá TOEIC chính thức của ETS (bổ sung) | Khoá học của nhà ra đề, khoảng 90 giờ | Không (B) | Khoảng 54–102 €, tuỳ nước và mô-đun (B) | Nội dung chính chủ | Miễn phí | [ETS Global](https://www.etsglobal.org/de/en/preparation-tool/toeic-official-learning-and-preparation-course-modules-123) |

### 5.3 Rút ra

- **Không đua:** kho đề, phát âm chuyên sâu, hội thoại AI, ghi chép tổng quát.
- **Ôn ngắt quãng không còn là điểm riêng.** Migii và The MVP TOEIC đều có.
- **Lợi thế thật:** miễn phí, offline, không tài khoản, dùng được tài liệu của chính người học. Trong các ứng dụng đã tra, chưa thấy cái nào có đủ cả bốn, nhưng danh sách này không đầy đủ.
- **Lời hứa một câu nên dùng:** "Đưa tài liệu TOEIC của bạn vào, Nhịp nhắc ôn đúng lúc và chỉ ra lỗi sai, ngay trên máy bạn."

**Định dạng đề năm 2026:** không tìm thấy thông báo chính thức của ETS hay IIG về thay đổi áp dụng ở Việt Nam. Tin đồn đổi TOEIC 4-Skills từ 03/08/2026 đến từ [một trang luyện thi Pháp](https://www.digischool.fr/articles/toeic/nouveau-toeic-4-skills-aout-2026/), và [một trang khác của cùng nơi](https://www.digischool.fr/articles/toeic/toeic-link/) ghi tháng 9 trang chính thức chưa đổi. Chưa cần sửa Nhịp.

## 6. Ý kiến từng chuyên gia

Năm vai do năm agent đóng, đánh giá độc lập trước, rồi đọc bài nhau và phản biện. Vai harness do người điều phối viết, sau khi đã thấy tin tóm tắt của ba vai. Đây là các góc nhìn mô phỏng, không phải ý kiến của người thật.

| Vai | Nhận định chính | Việc số 1 | Đổi ý sau phản biện |
| --- | --- | --- | --- |
| Kiến trúc sư | Giữ kiến trúc, giảm phạm vi | Phiên bản và gói chẩn đoán | Tỉ trọng Nói & Viết từ 40% còn 33%; hạ mức lỗi `baseRev` |
| Giáo viên TOEIC | Đúng định dạng, nhưng không có gì để luyện | 60 câu Part 2 và 5 đã duyệt | Từ "một đề 200 câu" xuống 60–100 câu |
| Khoa học học tập | Lõi ôn từ vững, lớp "huấn luyện viên" nói quá | Đường vào không cần agent; kế đó là nhãn điểm | Rút nhận định Part 7 luôn bị coi là yếu nhất |
| Trưởng sản phẩm | Thu hẹp lời hứa và phạm vi | Quan sát 5 người mới cài | Nói & Viết từ "đóng băng" sang "tách gói" |
| Người học mới (450 điểm) | "Là cuốn sổ, chưa phải nơi để học"; dễ bỏ sau 10–30 ngày | Quan sát 5 người, hoặc có câu luyện trong gói | Bản web cho điện thoại: từ "chưa nên" sang "nên thử" |
| Harness | Đường dòng lệnh tốt, MCP gây kẹt | Chỉ còn một đường | Xem bất đồng 4 |

**Đồng thuận:** thêm nội dung bằng agent là phần nâng cao, không phải trục chính. Chế độ `index.html` nên đóng băng. Chỉ gỡ tên sách khỏi bộ 400 từ có thể không đủ, phải hỏi nguồn gốc trước.

**Còn bất đồng**

1. **Việc đầu tiên là gì?** Giáo viên: "sửa trang trống trước, thử sau; ai cũng biết nó trống rồi". Trưởng sản phẩm: quan sát người thật trước. Kiến trúc sư: phải nhận được báo lỗi trước. Người học mới đáp lại: "tôi sẽ gỡ ứng dụng chứ không gửi gói chẩn đoán".
   *Tôi chọn:* làm bản nhỏ nhất của nội dung rồi thử với 5 người trước khi soạn đủ 60 câu.
2. **Phiên đầu gồm gì?** Khoa học học tập và trưởng sản phẩm: 5 thẻ từ. Người học mới, giáo viên: phải có câu TOEIC, nếu không sẽ không giống ứng dụng luyện thi.
   *Tôi chọn:* cả hai, vì chỉ thêm vài phút.
3. **Nói & Viết:** kiến trúc sư muốn đóng băng tại chỗ vì đã là bước cài riêng. Ba vai muốn tách gói. Khoa học học tập không phản đối giữ, miễn là đừng quảng bá là giúp tăng điểm.
   *Tôi chọn:* đóng băng; việc tách hẳn tốn công mà người học chưa được lợi ngay.
4. **Sửa harness thế nào?** Tôi đề xuất dặn agent ưu tiên dòng lệnh. Kiến trúc sư cho là chưa đủ, phải bỏ tool ghi khỏi cấu hình MCP trong kho.
   *Tôi nghiêng về kiến trúc sư*, nhưng nên thử bằng eval trước khi chốt.
5. **Ký số trước hay sau?** Trưởng sản phẩm: trước, vì cảnh báo Windows chặn ngay bước đầu. Kiến trúc sư: chờ có người dùng.
   *Tôi để bạn quyết định*, vì tốn tiền hằng năm.

## 7. Danh sách việc theo ưu tiên

Mã A–D chỉ dùng trong báo cáo này.

### Nên làm

| Mã | Việc | Lý do và dẫn chứng | Công sức | Nếu không làm |
| --- | --- | --- | --- | --- |
| A1 | Làm rõ nguồn 400 từ; nếu chép từ sách thì thay bằng từ TSL với nghĩa tự soạn | `js/domain/vocab-packs.js:2`, `docs/ke-hoach.md:150` | Nhỏ, rồi vừa | Bị khiếu nại bản quyền; người học ôn từ ít gặp trong đề |
| A2 | Phiên học đầu: 5 thẻ từ và khoảng 10 câu Part 5, có nhánh "tự học" | Mục 4; `js/domain/seed.js:86` đã có câu mẫu | Vừa | Người mới bỏ vì trang trống |
| A3 | Hiện phiên bản, gói chẩn đoán không chứa dữ liệu học, giữ nhật ký cũ | `tools/launch.mjs:296`, `js/core/namespace.js:17` | Nhỏ | Không sửa được lỗi của người khác |
| A4 | Quan sát 5 người mới cài đến khi xong phiên đầu | Chưa có số liệu người dùng nào | Nhỏ đến vừa | Tiếp tục ưu tiên theo phỏng đoán |
| A5 | Soạn 60 câu Part 2 và 5, có người giỏi TOEIC duyệt | Mục 4, mục 5.1 | Lớn | Hết 400 từ là hết việc để học |
| A6 | README nói rõ ai dùng được gì, chưa có bản điện thoại, có ảnh cách qua cảnh báo Windows | `README.md:64-65`, `README.md:105-113` | Nhỏ | Người học thất vọng sau khi cài |
| A7 | Kiểm thử trình duyệt trên CI khi sửa `js/`, `css/` | Mục 3 | Vừa | Người dùng gặp lỗi giao diện trước bạn |
| A8 | Vá eval: S7 phải kiểm việc hỏi lại; báo riêng "bị chặn quyền"; thêm một kịch bản MCP | Mục 2.3 | Vừa | Eval tiếp tục báo đạt nhầm |

### Nên đổi

| Mã | Việc | Lý do và dẫn chứng | Công sức | Nếu không làm |
| --- | --- | --- | --- | --- |
| B1 | Điểm trang chủ ghi "ước tính", kèm khoảng sai số | `js/features/dashboard.js:107-113` | Nhỏ | Người học tin vào dao động ngẫu nhiên |
| B2 | Harness chỉ còn một đường ghi; sửa lệnh eval trong README | Mục 2.1 | Nhỏ | Agent dừng giữa chừng |
| B3 | Thêm nội dung chỉ cần build, kiểm cấu trúc và `verify`; để máy tự gọi `verify` | Mục 2.2 | Nhỏ | Đáp án sai lọt qua; agent luôn báo không đạt |
| B4 | Đổi tên ROI Coach và Mistake Drill; cho lỗi "đã vững" quay lại sau 1–2 tuần | `js/domain/stats.js:403-560`, `js/domain/exercises.js:234` | Vừa | Tên hứa nhiều hơn việc làm |
| B5 | Cập nhật `docs/ke-hoach.md`, `docs/harness.html`, phiên bản Node | Mục 2.2, mục 3 | Nhỏ | Agent và người đóng góp làm theo thông tin cũ |
| B6 | Đóng băng chế độ `index.html`, sửa lỗi hai tab, thêm nút chuyển dữ liệu | Mục 3 | Vừa | Mất dữ liệu âm thầm, hai lần công kiểm thử |

### Nên bỏ

| Mã | Việc | Lý do và dẫn chứng | Công sức | Nếu không làm |
| --- | --- | --- | --- | --- |
| C1 | Test, eval, tài liệu lưu trữ và `docs/danh-gia/` khỏi gói tải về | 4,6/18,1 MB là test và eval | Nhỏ | Gói nặng và khó hiểu hơn mức cần |
| C2 | Hướng phát triển ghi chép kiểu Notion và Studio Mermaid. Giữ dữ liệu và chức năng đã có | Không phải lý do người ta chọn ứng dụng TOEIC | Nhỏ | Tiếp tục nở phạm vi |

### Chưa nên làm

| Mã | Việc | Vì sao chờ | Công sức | Rủi ro khi chờ |
| --- | --- | --- | --- | --- |
| D1 | Chuyển ES modules, framework, Electron | Không giải quyết vấn đề nào của người học | Lớn | Thấp |
| D2 | Ứng dụng điện thoại riêng | Thử bản web tĩnh trước, sau khi có kết quả A4 | Lớn | Mất nhóm chỉ học trên điện thoại |
| D3 | Mở rộng Nói & Viết, Từ điển Hình ảnh, MCP | Cần thêm sách, 600 MB hoặc tài khoản AI | Lớn | Thấp |
| D4 | Bộ tối ưu tham số FSRS | Lợi ích đo được nhỏ (`docs/khoa-hoc-hoc-tap.md`) | Lớn | Thấp |

**Thứ tự gợi ý:** A1 và B1 → A2, A3, A6, C1 → A4 → phát hành → B2, B3, B5 → A5 theo kết quả quan sát.

## 8. Quyết định cần chủ dự án chọn

1. **Bộ 400 từ do bạn tự chọn và tự viết nghĩa, hay lấy từ sách?** Nếu lấy từ sách, nên thay trước khi phát hành. Nếu tự soạn, vẫn nên bỏ cách chia Stage/Unit theo sách. Đây không phải tư vấn pháp lý.
2. **Người dùng chính là ai: người tự học, hay người đang có lớp và tài liệu?** Tôi đề xuất phục vụ cả hai ở màn hình đầu bằng một câu hỏi, nhưng ưu tiên người tự học.
3. **Có trả tiền ký số cho bản Windows không?** Có thì bớt cảnh báo lúc cài. Không thì cần ảnh hướng dẫn rõ hơn. ADR-007 ước tính 10 USD/tháng, giá này chưa kiểm lại.
4. **Ai duyệt câu hỏi tự soạn?** Trợ lý có thể viết nháp, nhưng câu sai kiến thức còn hại hơn thiếu câu.

**Chủ dự án đã trả lời (23/12/2026)**

1. Bộ 400 từ: xoá. Đã gỡ khỏi mã.
2. Người dùng chính: phục vụ cả hai nhóm. Màn hình đầu cần một câu hỏi rẽ nhánh "Tôi tự học" hoặc "Tôi đang có lớp".
3. Ký số Windows: có. Lưu ý trước khi mua: theo kết quả tìm kiếm (mức B), mọi loại chứng chỉ giờ đều phải tích luỹ uy tín với SmartScreen, nên cảnh báo có thể chưa hết ngay. Chưa xác minh được loại nào nhận cá nhân ở Việt Nam. Vẫn cần ảnh hướng dẫn ở A6.
4. Câu hỏi tự soạn: không làm theo hướng này. Nhịp phục vụ người có tài liệu, có AI hỗ trợ đưa vào ứng dụng. Người chưa có tài liệu thì AI gợi ý và tìm bộ đề cho họ.

**Hệ quả với danh sách việc:** đường AI trở thành trục chính, trái với đồng thuận của các vai ở mục 6. B2 và A8 (sửa đường MCP và eval) thành việc phải làm trước phát hành. A5 và phần câu tự soạn của A2 tạm bỏ; thay bằng luồng "Nhờ AI tìm đề". Cần nói rõ ở README là phải có trợ lý AI.

## 9. Giới hạn của bản đánh giá

- Mỗi cấu hình eval chỉ chạy một lượt, trên ba trong 12 kịch bản, trong môi trường có nhiều plugin khác. Kết luận "MCP gây kẹt" khớp ở cả S4 và S13, nhưng chưa phải tỉ lệ ổn định.
- Cấu hình C tắt mọi MCP, không riêng `nhip`. Nhật ký hai lượt trượt cho thấy tool bị chặn đúng là của `nhip`.
- MCP `toeic-speaking` không kiểm được vì `engine/` chưa cài ở máy này.
- Không có người học thật nào tham gia. Mốc "bỏ sau 10–30 ngày" là suy luận.
- Không chạy trình cài thật, không đo lại dung lượng cài đặt, không kiểm từng luồng giao diện; phần đó thuộc phiên kiểm thử khác.
- Nhiều giá quốc tế chỉ ở mức B. Study4 chặn truy cập tự động nên chưa có giá. Các ứng dụng Dol, Abboip, Benzen chưa tra.
- Bằng chứng khoa học được kiểm qua tóm tắt bài báo, không đọc toàn văn.
