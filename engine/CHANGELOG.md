# Changelog

## Chưa phát hành – gộp vào Nhịp TOEIC 2.0 (nhánh feat/2.0-nhip)

Theo ADR-006 và kế hoạch v4 (`../docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`).

- **G1:** mã nằm ở `engine/` của repo gộp; Nhịp ở gốc.
- **G2:** `toeic-app serve --engine`: chế độ bộ máy chỉ có API, cổng tự chọn, in một dòng JSON khi sẵn sàng; mọi
  yêu cầu cần header `X-Engine-Key` bằng khoá trong biến môi trường `TOEIC_ENGINE_KEY`; từ chối yêu cầu có
  `Origin` hoặc `Host` lạ. App cũ (không `--engine`) không đổi.
- **G3:** cờ `--exit-on-stdin-close` (chỉ dùng với `--engine`): bộ máy tự tắt khi đầu vào chuẩn đóng, tức là khi
  máy chủ Nhịp thoát hay chết bất ngờ; tắt êm trong tối đa 5 giây. Máy chủ Nhịp (`tools/server.mjs`,
  `tools/lib/engine.mjs`) khởi động, theo dõi, tắt bộ máy và chuyển tiếp `/api/sw/*` tới `/api/*` của nó; dữ
  liệu và cấu hình của bộ máy khi chạy dưới Nhịp nằm ở `<thư mục dữ liệu Nhịp>/noi-viet/`.
- **G4:** harness chung với Nhịp: `npm run check` ở gốc repo chạy cả pytest của engine khi `engine/` có thay đổi
  (hoặc `--engine`, hoặc trên CI); `.mcp.json` ở gốc khai `toeic-speaking` với dữ liệu `du-lieu/noi-viet/`; quy trình
  cho agent ở `../docs/agent/noi-viet.md`; CI chạy khi có PR vào `main`. README sửa lệnh MCP cho thư mục `engine/`
  (trước đây trỏ vào gốc repo, hỏng từ G1).

## 0.7.1 – Chấm tự động qua Claude Code (05/12/2026)

Phần A của docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md; giao diện mới (phần D) để cho 0.8.0.

### Thêm
- **Chấm tự động qua Claude Code, phần backend** (docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md A1): app tự chạy
  `claude -p` của máy, đăng nhập bằng gói Claude, chấm cả bài rồi viết tổng kết. Chỉ nạp MCP server của
  app (`--strict-mcp-config`), chỉ cho phép các tool đọc bài và gửi điểm (`--permission-mode dontAsk` từ
  chối mọi tool khác), không lưu bản ghi phiên (`--no-session-persistence`), bỏ `ANTHROPIC_API_KEY` khỏi
  môi trường để không bao giờ tính phí API. Tiến độ đọc từ điểm đã lưu; có nút dừng (tắt cả MCP server
  con) và giới hạn 40 phút. API mới: `GET /api/claude-code`, `POST /api/claude-code/grade`,
  `GET /api/claude-code/jobs/{id}`, `POST /api/claude-code/jobs/{id}/stop`.
- **Nút "Chấm tự động" ở trang Xem lại** Speaking và Writing (A2): khối "Chấm tự động (Claude Code)" đứng
  trên hai cách cũ, nói rõ dùng gói nào và Claude nhận những gì (bản ghi âm không gửi), thanh tiến độ
  "Đã chấm 4/11 câu", nút Dừng. Khi Claude Code dùng được, đây là nút chính và "Chép lời nhắn" thành nút
  thường; khi máy chưa cài hoặc chưa đăng nhập, khối chỉ còn một dòng nói cần làm gì, hai cách cũ giữ nguyên.

## 0.7.0 – Luyện câu lẻ, luyện nối nhiều đề, giao diện mới (05/12/2026)

### Thêm
- **Luyện câu** (docs/luu-tru/PLAN_0_7_PRACTICE.md): trang mới (mục "Luyện câu" trên thanh điều hướng, nút
  "Luyện câu" ở mỗi đề) để chọn một câu, một phần hay nhiều câu ở nhiều đề, sắp thứ tự rồi luyện liên tiếp;
  mỗi câu có lối tắt "Luyện ngay".
  - Màn thi (gói đề, video, Writing) chạy đúng các câu đã chọn, giữ màn Directions trước mỗi phần và thời
    gian ETS từng câu. Luyện câu 6–7 hoặc 9–10 không kèm câu đầu phần vẫn có phần nghe tình huống / thời
    gian đọc tài liệu. Writing câu 1–5 khi luyện lẻ: 1 phút 36 giây mỗi câu (8 phút cho 5 câu).
  - Mỗi đề trong danh sách là một bài riêng; xong đề này app mở đề kế tiếp, cuối cùng là trang "Đã luyện
    xong" có link xem lại từng bài.
  - Bài luyện được chấm từng câu như bài đủ đề (Claude Desktop, Claude Code, Claude API) nhưng chỉ có điểm
    từng câu và tổng điểm thô, **không quy đổi 0–200**. API nhận thêm `questions`; MCP, prompt chấm và báo
    cáo làm theo các câu của bài thay vì cứng 11/8 câu.
- `DESIGN.md`: quy tắc giao diện (token đo từ GOV.UK Design System, component, cách dùng) và trang
  `/styleguide.html` bày mọi component ở mọi trạng thái (docs/luu-tru/PLAN_TASTE_UI.md).
- Trang **Cài đặt** làm lại (docs/luu-tru/PLAN_UX_MCP.md): kết nối Claude Desktop theo 4 bước có dấu xong/chưa và
  giờ Claude gọi app gần nhất; lệnh `claude mcp add` điền sẵn cho Claude Code; bảng "Dữ liệu và cấu hình
  nằm ở đâu" (thư mục dữ liệu, đề, CSDL, mô hình, `config.toml`, cấu hình Claude Desktop, API key trong
  Windows Credential Manager) với nút Chép và Mở thư mục; đoạn cấu hình thủ công để tự dán.
- MCP: prompt `fill_writing_exam` và `mark_video_exam`; gợi ý mã bài/mã đề khi chọn prompt; tham số điểm
  khai báo đủ JSON Schema; app ghi giờ và tên tool của lần gọi gần nhất.
- `toeic-app config show` in các đường dẫn; `connect-claude` in thêm lệnh cho Claude Code.

### Thay đổi
- Cân lại giao diện ở màn PC và laptop: hai ô đầu trang chủ cùng khung, nút cùng đáy; nút ở danh sách đề
  thẳng cột (Làm bài · Luyện câu · Xem & sửa đề · ⋯); trang chủ chỉ hiện 3 bài gần nhất (có "Xem tất cả");
  hai khung "Thêm đề mới" cùng thứ tự và cao bằng nhau; Cài đặt cho chữ phủ hết khung, đường dẫn chỉ xuống
  dòng sau dấu `\`; hai cách chấm ở trang Xem lại thẳng hàng.
- Giao diện mới theo GOV.UK Design System cho mọi trang trừ màn thi: thanh đầu trang xanh và
  điều hướng gạch dưới trang đang mở, chữ 19 px, góc vuông, nút xanh lá có vệt đáy, focus nền vàng, khối
  điểm và lời mời chấm kiểu inset, dòng câu kiểu summary list, mục mở rộng là liên kết có tam giác, các bước
  có dấu tròn nối vạch dọc, tab câu Writing kiểu tab GOV.UK. Màn thi không đổi. Ảnh trước/sau:
  docs/design/shots/.
- Lời nhắn chép sang Claude (chấm Speaking, chấm Writing, điền đề Writing) ghi rõ server, mã chính xác,
  các tool theo thứ tự và kết quả cần báo lại; dán được vào cả Claude Desktop lẫn Claude Code, xem trước
  được trước khi chép.
- Trang Xem lại: hai cách chấm đặt cạnh nhau (Claude Desktop/Claude Code theo gói, Claude API tính phí).
- MCP: hướng dẫn chung của server ngắn lại, nêu quy ước mã đề `writing:<thư mục>`; lỗi khi điểm Writing bị
  từ chối liệt kê từng dòng.
- Tên app trên giao diện đổi thành "Luyện TOEIC" (có cả Writing); tên bộ cài giữ nguyên.
- Trang chủ thân thiện hơn: tiêu đề "Hôm nay luyện gì?", danh sách đề và bài đã làm lên trước, hai khung
  thêm đề (video, Writing) gom vào mục "Thêm đề mới" ở cuối, đặt cạnh nhau trên màn rộng.
- Khoảng điểm quy đổi (Speaking và Writing) hẹp lại còn 20 điểm quanh điểm giữa, ví dụ 140–160 thay cho
  130–170; bỏ việc nới khoảng khi Claude không chắc. Bài đã chấm cũng hiện theo cách tính mới.
- Email câu 6–7 của đề Writing bỏ dòng From/To cho gọn; chỉ còn Subject, Sent và nội dung (màn thi, trang
  Xem lại, màn Xem & sửa đề).

### Sửa lỗi
- Xem & sửa đề Writing: mục "Tài liệu gốc" không còn hiện chữ "null" khi đề không có tên file; ô
  "Từ thứ hai" không còn tràn khỏi khung.
- Thử độ ổn định ghi âm: bảng kết quả cuộn ngang trên điện thoại thay vì tràn khỏi khung.
- Thêm đề từ Word: phần đầu email nằm trong bảng (nhãn một cột, giá trị một cột) không còn lọt vào nội dung
  email; Subject và Sent được nhận đúng.

## 0.6.0 – Luyện Writing, chấm qua Claude API (03/12/2026)

### Thêm
- **Luyện TOEIC Writing** (docs/luu-tru/PLAN_WRITING.md, bước W0–W7):
  - Gói đề Writing (`writing.json` + tranh câu 1–5) có bộ kiểm tra, và đề mẫu tự soạn `writing-001`.
  - Màn thi Writing trong khung 16:9 giống máy thi: 8 câu, câu 1–5 chung 8 phút đi qua lại bằng Back/Next,
    câu 6–7 mỗi câu 10 phút, câu 8 30 phút; cảnh báo trước khi rời câu không quay lại được; tự chuyển khi
    hết giờ; đồng hồ ẩn/hiện được; màn Directions trước mỗi phần.
  - Ô soạn như đề thật: tắt kiểm tra chính tả, chặn phím tắt và dán từ ngoài, có nút Copy/Cut/Paste/Undo/
    Redo và số từ. Bài tự lưu 5 giây một lần.
  - Trang Xem lại bài Writing: đề, bài viết, số từ, số câu, thời gian từng câu, câu 1–5 có dùng đủ hai từ
    cho sẵn không, câu 8 đủ 300 từ chưa. Bài Writing nằm chung danh sách "Bài đã làm".
  - Chấm qua Claude Desktop (MCP): tool `get_writing_test` (kèm tranh), `submit_writing_grade`,
    `submit_writing_summary` và prompt `grade_writing`. Điểm từng câu theo thang ETS, nhận xét tiếng Việt,
    bài đã sửa và bài mẫu; lỗi được tô trong bài viết. Khoảng 0–200 là ước tính do app tính.
  - Thêm đề Writing từ file Word (.docx) và ảnh chụp đề (kéo thả, chọn file hoặc dán Ctrl+V). App đoán
    sẵn 8 câu rồi mở màn **Xem & sửa đề Writing**: mỗi câu một tab, có công cụ khoanh vùng để cắt tranh
    câu 1–5 khỏi ảnh chụp cả trang. Claude Desktop điền đề qua tool `get_writing_sources` và
    `save_writing_exam` (tự cắt tranh theo vùng Claude chọn).
  - Thêm đề Writing từ file PDF: đọc chữ từng trang và ảnh trong file (thư viện mới `pypdf`, BSD-3).
  - Thêm đề Writing từ video YouTube (bước W7): dán link, app tải video, giữ mỗi màn hình một ảnh
    (tối đa 30) rồi xóa video; Claude chọn màn có đề, điền chữ và cắt tranh qua `get_writing_sources` /
    `save_writing_exam` (nay nhận tới 30 ảnh, kèm thời điểm `at_s` trong video).
- **Chấm qua Claude API** (SPEC 9, bước W6), cho cả bài Speaking và Writing: nút **Chấm ngay qua API** ở
  trang Xem lại, chọn Haiku 5.5, Sonnet 5.5 hoặc Opus 5.5, màn hình ghi rõ thứ gì được gửi lên Anthropic.
  Mỗi câu một request (tối đa 3 cùng lúc) với structured output theo schema chấm; kết quả qua bộ kiểm tra
  của app, sai thì gửi lại một lần; xong thì tổng kết. Chấm lại chỉ làm các câu còn thiếu. API key cất
  trong Windows Credential Manager (thẻ mới trong **Cài đặt**). Token và chi phí ước tính ghi vào
  `api_usage` và bảng mới `writing_api_usage` (migration 0007). Thư viện mới: `anthropic` (Apache-2.0),
  `keyring` (MIT).
- Màn thi đổi sang một khung 16:9 giữa nền tối, chữ co theo khung, giống máy thi của ETS. Đề video lấp
  đầy khung, chỉ còn thanh tiêu đề của video. Lúc thi không còn chữ tiếng Việt hay nút trên màn (bỏ ô
  "Mic đang ghi"; chấm đỏ cạnh RESPONSE TIME cho biết đang ghi). **Thoát** ở góc hoặc phím **Esc** mở menu
  tạm dừng: Tiếp tục thi, Làm lại câu này (đề video), Thoát bài thi. Thanh tiêu đề màn Directions ghi
  "TOEIC Speaking".
- Tách đề tự cắt ảnh câu 3–4 và câu 8: so khung chụp với nền chung của các màn đếm ngược (câu 1, 2, 5,
  6, 7, 11) để bỏ thanh tiêu đề, logo, đồng hồ. Không chắc thì giữ nguyên khung. Nguyên khung vẫn được
  lưu, có nút **Dùng nguyên khung** để dùng lại. Đo trên Mock Test 4 (1080p) và 5 (360p): cắt đúng tranh
  và tài liệu, mất 0,2–1,5 giây.
- Âm lượng đề video đều hơn: app đo độ to tiếng đề (phần có tiếng nói) và hạ video to xuống khoảng −24
  dBFS; tiếng bíp nhỏ theo cùng mức thay vì luôn to như cũ.
- Kiểm tra mic báo khi tiếng nhỏ (dưới −35 dBFS lúc nói), chỉ cách tăng mic trong Windows; màn bắt đầu
  thi đợi bạn bấm **Vẫn bắt đầu thi**. Trang Xem lại có thêm chỉ số **Mức nói** (nhỏ/vừa/to) từng câu.

### Sửa
- Nút chính bị tắt (ví dụ **Bắt đầu chấm** khi đang chấm) giữ màu nền, chữ vẫn đọc được.
- Mic bị chặn hoặc không có mic: màn thi báo rõ bằng tiếng Việt và có nút **Kiểm tra mic**, thay cho
  thông báo lỗi khó hiểu.
- Sau khi cập nhật app, trình duyệt không còn giữ CSS/JS cũ làm vỡ giao diện: file giao diện luôn được
  kiểm tra lại với app.
- Đề video: đầu mỗi câu (câu 2–11) không còn dính đuôi của câu trước. Trước đây mốc bắt đầu đặt ngay lúc
  đồng hồ trả lời của video hết, nên khi thi vẫn thấy màn "Stop Talking" và nghe 1–2 giây cô giáo đọc bài
  mẫu. Giờ app xem thêm hình: bỏ các cảnh không phải màn đề (khung nhỏ có giáo viên) và các thông báo ngắn
  dưới 2,5 giây, bắt đầu từ màn đề hoặc màn hướng dẫn đầu tiên đứng yên. Áp dụng khi nhập video mới, khi bấm
  Gợi ý mốc và qua MCP; file mốc đã lưu không bị ghi đè. Đo trên Mock Test 4 và 5: cả 10 câu đều bắt đầu
  đúng màn đề, mỗi đề mất thêm khoảng 1 giây.
- Tải từ YouTube mặc định chọn **Nét** (tối đa 1080p) thay cho Nhanh (360p): ở 360p chữ tài liệu câu 8 khó
  đọc và ảnh câu 3–4, 8 bị mờ. Nếu YouTube không cho tải bản nét, app vẫn tự quay về 360p như trước.

## 0.5.1 – Âm có thể chưa chuẩn ở trang Xem lại (26/11/2026)

### Thêm
- Giai đoạn 5-PA, bước PA4: trang **Xem lại** hiện âm có thể chưa chuẩn.
  - Trong transcript, từ có âm nghi sai được gạch chân bằng nét lượn sóng; dòng của câu có nhãn "N âm nên
    nghe lại".
  - Mục "Âm có thể chưa chuẩn" ghi âm đúng, âm máy nghe giống và gợi ý cách sửa; nút **Nghe** phát đúng đoạn.
  - Nút **Âm này đúng** (có Hoàn tác) lưu vào bảng mới `phone_feedback` (migration 0005), dùng để chỉnh
    ngưỡng sau này. API mới: `GET/PUT/DELETE /api/sessions/{id}/phone-feedback`; tóm tắt phân tích có thêm
    `phone_level`.

### Sửa
- Trang Xem lại (từ R5) mất khoảng cách giữa các chỉ số và cỡ chữ của transcript, vì CSS vẫn nhắm vào class
  cũ `.item`.

## 0.5.0 – Phát âm theo âm, chạy trên máy (26/11/2026)

### Thêm
- Bộ cài kèm model âm vị (`models/phone-xlsr53-int8`, 356 MB, Apache-2.0); bộ cài kiểm tra mã SHA-256 trước
  khi đóng gói, và lần chạy thử bộ cài kiểm tra cả phần phát âm theo âm.
- Giai đoạn 5-PA, bước PA0 (đo thử, chưa vào app):
  - `scripts/pa0_download.py`, `pa0_export.py`, `pa0_measure.py` và `pa0_run.ps1`.
  - Nhóm thư viện `pa` chỉ dùng khi phát triển: torch, torchaudio, transformers, onnx.
  - Đo hai model wav2vec2 âm vị và ZIPA-CR small, mỗi model bản fp32 và INT8, trên speechocean762 và bài thi
    của bạn: tốc độ, RAM, độ lệch âm vị, và độ khớp của 4 cách tính GOP với điểm chuyên gia.
  - Kết quả (`docs/luu-tru/PLAN_PHASE_5PA.md` mục 6b): chọn wav2vec2-xlsr-53 INT8 với GOP theo xác suất; bỏ ZIPA.
- Giai đoạn 5-PA, bước PA1: phiên âm chuẩn (`src/toeic_grader/pronunciation/`, chưa nối vào phân tích).
  - `lexicon`: mọi cách đọc của từ trong từ điển CMU (126.052 từ), dựng bằng `scripts/build_cmu_phones.py`.
  - Không đoán: số viết bằng chữ số, từ không có trong từ điển và từ đệm được ghi lý do "không đo".
  - Trên bài thi của bạn: tra được 98,3 % số từ.
  - `phoneset`: bảng 39 âm ARPAbet → ký hiệu IPA của model, mỗi âm đúng một ký hiệu; có kiểm tra model
    tải về có khớp bảng này không.
- Giai đoạn 5-PA, bước PA2: căn âm và GOP (chưa nối vào phân tích).
  - `pronunciation/gop.py`: căn âm CTC, từ "không đo" thành ô nhận mọi âm, chọn cách đọc khớp nhất, GOP
    theo posterior, âm nghe được thay thế, tối đa 3 âm nghi sai mỗi câu.
  - `pronunciation/acoustic.py`: chạy model ONNX, cắt đoạn dài 15 s.
  - Biến thể bình thường của tiếng Anh nói liền không bị tính là lỗi.
  - Ngưỡng hiệu chỉnh trên tập train của speechocean762. Trên tập test, 56,9 % số âm bị báo là lỗi thật (đoán
    ngẫu nhiên: 5 %). Chi tiết ở `docs/luu-tru/PLAN_PHASE_5PA.md` mục 6c.
  - /r/ sau nguyên âm không bắt buộc (giọng Anh–Anh không bị báo); độ chính xác trên test lên 59,1 %.
- Giai đoạn 5-PA, bước PA3: phát âm theo âm có trong phân tích.
  - Evidence có thêm `pronunciation.phone_level`: tối đa 3 âm "có thể chưa chuẩn" mỗi câu, kèm âm nghe được
    thay thế, xác suất lỗi và độ phủ của từ điển.
  - Prompt chấm hướng dẫn Claude dùng các âm này như bằng chứng phụ.
  - Model âm vị (`pronunciation/engine.py`) chỉ dùng khi đúng file đã hiệu chỉnh (SHA-256), nạp khi cần, tự
    giải phóng.
  - Cấu hình `[pronunciation]`. Lệnh mới `toeic-app models phone --from <file>`.
  - Phiên bản pipeline 1.1.
  - Cả pipeline trên 330 s audio: 76 s, RAM đỉnh 1,88 GB.
  - `scripts/bench_pipeline.py` nhận `--config`, để đo trên bản sao dữ liệu.

## 0.4.0 – Nhập video, chấm bằng Claude qua MCP, bộ cài, giao diện mới (26/11/2026)

### Thay đổi
- Menu **⋯** cạnh mỗi đề ở trang chủ: **Xem thử** (đề video, chuyển từ hàng nút vào menu), **Đổi tên**,
  **Xóa đề**. Dùng được bằng bàn phím (Enter, mũi tên, Esc).
  - Đổi tên sửa `title` trong manifest hoặc file mốc (`POST /api/exam/rename`), có Hoàn tác.
  - Xóa đề chuyển file vào `exams/.trash/` (`DELETE /api/exam`); Hoàn tác khôi phục thật trên server
    (`POST /api/exam/restore`). Thùng rác quá 7 ngày được dọn khi mở app. Không xóa được đề mẫu có sẵn,
    và không xóa khi đang tách đề. `GET /api/exams` có thêm `builtin` và `renamable`.
- Thiết kế lại giao diện, bước R5: trang **Xem lại** gọn và rà soát truy cập (`docs/luu-tru/PLAN_UI_REDESIGN.md`
  §4.6):
  - Đầu trang: khoảng điểm, cấp ETS và **3 việc nên luyện nhất**; chưa chấm thì có nút **Chấm bằng
    Claude** chép sẵn lời nhắn (hoặc chỉ sang Cài đặt khi Claude Desktop chưa kết nối).
  - 11 dòng gọn (điểm, tối đa hai nhãn, nút **Nghe**), bấm để mở chi tiết; "Mở tất cả / Đóng tất cả";
    dòng đang mở giữ nguyên khi trang làm mới. Bản ghi phát ở thanh cố định cuối màn hình.
  - Truy cập: liên kết "Tới nội dung chính" trên mọi trang, vùng bấm tối thiểu 44 px (cả tiêu đề mục mở
    rộng và ô nhập), sửa tràn ngang ở 375 px (trang ổn định ghi âm, xem lại, thi video), `lang="en"` cho
    chữ đề tiếng Anh để trình đọc màn hình đọc đúng giọng.
- Thiết kế lại giao diện, bước R4: màn hình **Xem & sửa đề** thay cho "Đánh dấu mốc"
  (`docs/luu-tru/PLAN_UI_REDESIGN.md` §4.4):
  - Hai trục thời gian: cả đề (bấm để tua và chọn câu) và câu đang chọn phóng to (kéo hai đầu đoạn, cờ
    P/R để chỉnh). Nút tua −1 s / −0,1 s / Phát / +0,1 s / +1 s.
  - Mỗi mốc có −0,5 s, +0,5 s, Đặt ở đây; mốc sai (kết thúc trước bắt đầu) bị từ chối ngay tại chỗ.
    **Nghe thử câu này** phát đúng các đoạn đề như khi thi.
  - **Tự lưu** khi file hợp lệ, báo lý do khi chưa; **Hoàn tác / Làm lại** (Ctrl+Z / Ctrl+Y) cho mọi thay
    đổi, kể cả Gợi ý mốc (bỏ hộp xác nhận) và Tách đề. Bỏ nút "Lưu file mốc".
  - Ô chữ có nhãn theo dạng câu; **Tách lại câu này**; nút Thi ngay / Xem thử sau khi lưu.
  - Phím tắt gom vào nút "?"; tên đề, thời gian tùy chỉnh, khung che đồng hồ, xuất gói đề vào mục
    "Nâng cao" đóng sẵn. Bảng tách đề cũ bỏ (bảng 11 ô ở trang chủ thay thế).
- Thiết kế lại giao diện, bước R3: trang chủ mới và tách đề tự chạy (`docs/luu-tru/PLAN_UI_REDESIGN.md` §4.2–4.3):
  - Trang chủ mở đầu bằng **Thi tiếp** (đề chưa làm, một nút Làm bài) và **Bài vừa làm**. Mỗi đề có chip
    trạng thái (Sẵn sàng / Đang tách đề 3/12 / Cần xem N câu / Chưa có đủ mốc) và một nút chính. Thẻ
    "Chấm bằng Claude" chuyển hẳn sang Cài đặt.
  - Ô **Thêm đề video** gộp làm một: kéo thả file, chọn file hoặc dán (thả) link YouTube; thanh các bước
    Tải lên → Kiểm tra → Đánh dấu mốc → Tách đề → Sẵn sàng.
  - Đánh dấu mốc xong thì **tự tách đề chạy nền** (`exams/auto_split.py`, `[import] auto_split = true`):
    ảnh câu 3–4 và 8, chữ câu hỏi, trả lời mẫu, đoạn văn câu 1–2 bằng Whisper; chỉ điền ô còn trống rồi
    lưu vào file mốc (có kiểm tra hợp lệ). Không đổi định dạng file mốc.
  - **Bảng 11 ô** (`GET /api/exam/board`, `board.js`): mỗi câu xanh / vàng kèm lý do / đỏ / đang tách;
    bấm ô mở màn hình đánh dấu đúng câu (`marker.html?...&q=N`). `GET /api/exams` có thêm `counts` và
    `split` cho đề video.
- Thiết kế lại giao diện, bước R2: màn thi mô phỏng bài thi thật (`docs/luu-tru/PLAN_UI_REDESIGN.md` §4.5):
  - Khung toàn màn hình: thanh **Question N of 11**, đề ở giữa, ô **PREPARATION TIME / RESPONSE TIME**
    dạng `00:00:45` ở dưới; chấm đỏ khi đang ghi. Trạng thái tiếng Việt vẫn có cho trình đọc màn hình.
  - Đề gói: màn **Directions** trước mỗi phần, đọc to, nêu đúng thời gian của đề; câu 5 đọc tình huống;
    câu 8–10 không hiện chữ câu hỏi; màn "End of the Speaking Test".
  - Đề video: ô đồng hồ của app phủ lên chỗ đồng hồ của video từ lúc đếm ngược đến hết phần trả lời, nên
    phần app đếm bù (video ngắn hơn chuẩn) nhìn liền mạch.
  - Màn bắt đầu tự kiểm tra mic 3 giây, nhớ kết quả trong ngày; bỏ việc chuyển sang trang kiểm tra mic.
    Nút Thoát hỏi lại khi đang thi.
- Sửa: khi phát một đoạn video, app gắn nhầm hàm theo dõi thời gian, nên hàm của đoạn trước vẫn chạy ở
  các đoạn sau (đồng hồ có thể nhảy số) và cách dừng dự phòng khi trình duyệt không có
  `requestVideoFrameCallback` không hoạt động.
- Thiết kế lại giao diện, bước R1 (`docs/luu-tru/PLAN_UI_REDESIGN.md`, duyệt 26/11/2026):
  - Hệ token CSS (`--color-*`, `--space-*`, `--radius-*`, `--dur-*`): chàm cho hành động chính, xanh lá
    cho đã xong, hổ phách cho cần xem, đỏ cho lỗi và ghi âm. Mọi cặp chữ/nền đạt tương phản ≥ 4,5:1, có
    test kiểm tra (`tests/test_ui_tokens.py`).
  - Bộ nút thống nhất (chính, phụ, nhẹ), vùng bấm tối thiểu 44 px, font Segoe UI.
  - Thanh điều hướng chung **Luyện thi · Đề thi · Bài đã làm · Cài đặt**; trên màn hẹp gọn một hàng.
    Trang **Cài đặt** mới gom kiểm tra mic, thử độ ổn định ghi âm và kết nối Claude Desktop.
  - Biểu tượng SVG từ Lucide (ISC) thay cho chữ thuần ở thanh điều hướng và nút.
  - Thông báo nhỏ cuối màn hình có nút **Hoàn tác** (`toast` trong `ui.js`). Xóa bài ở trang chủ dùng
    cách này thay cho hộp "Bạn có chắc?": bài biến mất ngay, chỉ xóa thật khi thông báo đóng.

### Thêm
- Tự đánh dấu mốc ngay khi thêm video (upload hoặc YouTube), `exams/auto_apply.py`:
  - Tìm đủ 11 câu và mốc hợp lệ thì tự lưu file mốc; thẻ "Thêm đề video" hiện "Thi ngay" cùng danh sách
    câu có đồng hồ trong video khác chuẩn và cách app bù hoặc cắt (MOCK TEST 4 và 5: câu 11 video chỉ
    cho chuẩn bị 30 s, app đếm thêm 15 s).
  - Thiếu câu thì mở màn hình đánh dấu với bản nháp đã điền (`marker.html?...&suggest=1`), chưa lưu.
  - Không bao giờ ghi đè file mốc có sẵn. Tắt bằng `[import] auto_marks = false`. Tác vụ YouTube có
    thêm bước `marking`; kết quả nằm ở trường `auto_marks` của API upload và tác vụ.
- MCP: tool `suggest_video_marks` (chỉ đọc) và `save_video_marks` (lưu đủ 11 câu, `replace=true` mới thay
  mốc cũ, giữ chữ đề, ảnh, phần chữa). `get_video_frame` với `at_s` chạy được khi video chưa có mốc.
- Bộ cài Windows (Giai đoạn 5, `docs/luu-tru/PLAN_PACKAGING.md`, quyết định A1):
  - `scripts/build_windows.py` dựng `dist\TOEIC-Speaking-Setup-<phiên bản>.exe` (khoảng 650 MB) bằng
    Inno Setup. Bộ cài gồm Python 3.12 dựng sẵn, đúng các gói trong `uv.lock` (gồm nhóm `youtube`),
    model Whisper `small` và giấy phép của từng gói.
  - Cài theo người dùng, không cần quyền quản trị. Trình cài bằng tiếng Việt; có lối tắt Start menu và
    màn hình. Gỡ app thì dữ liệu bài thi vẫn giữ.
  - Chạy bộ cài VC++ Runtime chính thức của Microsoft khi máy thiếu bản 14.44+. Ngưỡng này lấy từ phiên
    bản trình biên dịch ghi trong các DLL cần nó.
  - Không kèm file Silero VAD (giấy phép NC), có kiểm tra lúc dựng.
  - `scripts/smoke_windows.py` cài thử vào đường dẫn có dấu tiếng Việt trong môi trường không có
    uv/Python, rồi lần lượt mở app hai lần, phân tích hai câu đọc bằng TTS của Windows, gọi MCP qua
    stdio, thử `connect-claude`, gỡ ra và kiểm tra dữ liệu còn nguyên.
- Kết nối Claude Desktop một cú bấm: thẻ "Chấm bằng Claude" ở trang chủ, lệnh `toeic-app connect-claude`,
  API `/api/claude-desktop`.
  - Tìm `claude_desktop_config.json` ở mọi chỗ đã biết: `%APPDATA%\Claude`, thư mục MSIX
    `Packages\...\LocalCache\Roaming\Claude`, `%LOCALAPPDATA%\Claude-Data\...`, và thư mục của macOS.
  - Sao lưu file, chỉ thêm mục `toeic-speaking`, giữ nguyên các mục khác. File JSON hỏng thì từ chối sửa.
- `toeic-app serve`:
  - Tự tạo dữ liệu ở lần chạy đầu.
  - Mở lần hai khi app đang chạy thì chỉ mở lại trình duyệt. Nhận ra app qua API `/api/health`.
  - Cổng 8765 bị chương trình khác chiếm thì tự chọn cổng trống kế tiếp.
  - Mở trình duyệt khi server đã sẵn sàng, không mở trước.
- Bản cài dùng model đi kèm trong `<thư mục cài>\models`, trừ khi bạn đã đặt `[asr] models_dir` hoặc đã
  tải model vào thư mục dữ liệu. `toeic-app models download` vẫn tải vào thư mục dữ liệu.
- Giai đoạn 3: MCP server `toeic-speaking` (lệnh `toeic-mcp`, MCP Python SDK `mcp` 2.3.0, stdio). Bạn
  nhắn Claude "chấm bài thi gần nhất": Claude lấy bằng chứng, chấm theo rubric và lưu điểm vào app.
  - 7 tool chấm bài theo SPEC 8: `list_sessions`, `get_session_overview`, `get_item_evidence` (bằng
    chứng rút gọn còn khoảng một nửa, kèm ảnh câu 3–4 và 8–10), `get_rubric`, `submit_item_grade`,
    `submit_session_summary`, `get_learner_history`. Tool chỉ đọc có `readOnlyHint`.
  - 4 tool tách đề video: `list_video_exams`, `get_video_exam_draft`, `get_video_frame`,
    `save_exam_texts`.
  - Resource `toeic://rubric/{task}`, `toeic://sessions/{id}/report` (báo cáo Markdown); prompt
    `grade_session` gồm prompt chấm, quy trình và các quy tắc ưu tiên hơn skill `toeic-coach`.
- Phần chấm điểm dùng chung với chế độ API sau này (`grading/`): schema `item_grade` và
  `session_summary` (SPEC 11), kiểm tra thang điểm theo dạng câu bằng code với lời báo lỗi chỉ đúng
  trường sai, lưu điểm, lịch sử chấm lại (`grade_history`, migration `0004_grading.sql`).
- Quy đổi tạm sang 0–200 (`grading/scale.py`, câu A đã duyệt): tuyến tính, hiện dạng khoảng ±15 làm
  tròn ra bội số 10, nới thêm ±10 khi từ 3 câu trở lên không chắc; cấp độ theo bảng 8 cấp Speaking của
  ETS (Score Descriptors, 10/2024).
- Prompt chấm `prompts/grader_system.md` (SPEC 10) và rubric 5 dạng câu do app tự diễn đạt lại.
- Trang xem lại hiện điểm từng câu, độ tin cậy, nhận xét (bấm mốc thời gian để nghe lại), bài mẫu gợi
  ý, khoảng điểm và ưu tiên luyện tập; trang chủ ghi "Đã chấm". API `/api/sessions/{id}/grades`.
- `scripts/build_mcpb.py` đóng gói `dist/toeic-speaking.mcpb` (`server.type = "uv"`, chỉ chứa phần MCP và
  6 gói cần thiết); README hướng dẫn kết nối Claude Desktop, `.mcpb` và Claude Code.
- Giai đoạn 2b: thẻ "Thêm đề video" ở trang chủ. Upload file video (có thanh tiến độ, giới hạn
  `[import] max_upload_mb`) hoặc dán link YouTube (yt-dlp, chất lượng "Nhanh" 360p hoặc "Nét" ghép hình
  và tiếng bằng PyAV, có thể dùng cookie trình duyệt, hủy giữa chừng). App kiểm tra codec (không chuyển
  mã, HEVC bị từ chối), đóng gói lại `.mov`/`.mkv` thành `.mp4`, lưu kèm `source.json` rồi mở màn hình
  đánh dấu. Endpoint `/api/videos/capabilities`, `/upload`, `/import-youtube`, `/jobs/{id}`; mục cấu
  hình `[import]`; nhóm cài thêm `youtube` (`uv sync --extra youtube`).
- Gợi ý mốc tự động trên màn hình đánh dấu (`exams/auto_marks.py`, `POST /api/exam/suggest-marks`): tìm
  tiếng bíp trong tiếng video, khớp với lịch 11 câu (quy hoạch động) để điền đoạn đề, `P`, `R` và trả
  lời mẫu; chỉ là bản nháp, có ghi chú từng câu, câu thiếu tiếng bíp để trống.
- Gợi ý mốc nhận ra video dùng hai tiếng bíp (bắt đầu và hết giờ): ghép thành từng khoảng giờ, khớp
  lịch theo độ dài khoảng (gồm cả 3 s chuẩn bị của câu 5–10), cắt đoạn đề ở tiếng hết giờ chuẩn bị, lấy
  trả lời mẫu đúng bằng khoảng trả lời trong video và ghi chú khi khoảng này ngắn hơn chuẩn. Kết quả có
  thêm `end_beep_hz`.
- Tách đề tự động (`exams/split_exam.py`, `POST /api/exam/split`, `GET /api/exam/split/{id}`): chạy
  nền, có thanh tiến độ; chụp ảnh câu 3, 4, 8 từ video, chép lời câu hỏi câu 5–11 và trả lời mẫu, lấy
  lời đọc mẫu làm đoạn văn câu 1–2; không ghi đè ô đã điền. Màn hình đánh dấu có thẻ "Tách đề tự
  động" với bảng 11 câu. Kế hoạch: `docs/luu-tru/PLAN_SPLIT_EXAM.md`.

- Trang xem lại tô vàng các từ máy nghe không chắc (độ tin cậy dưới `[asr] low_conf_p`), ghi số từ
  không chắc của mỗi câu; bấm vào một từ để nghe lại đoạn quanh từ đó. API `/analysis` trả thêm
  `words` (từ, mốc thời gian, độ tin cậy), `low_conf_p` và `low_conf_count`.

### Sửa
- Gợi ý mốc với video MOCK TEST 4 (hai tiếng bíp): trước chỉ đúng câu 4–7 và 9, câu 1–3, 8, 10, 11
  bị lệch một nhịp; nay đúng cả 11 câu.
- Màn hình đánh dấu không còn hiện chữ "null" lạc chỗ sau khi gợi ý mốc.

### Thay đổi
- Hoàn thiện giao diện lần 2 (impeccable):
  - Xem lại: "Đã cắt đuôi tiếng bíp" và "Đã phân tích" (đúng ở hầu hết các câu) chuyển lên phần tóm
    tắt; mỗi câu chỉ còn các cờ cần chú ý, và chip trạng thái khi chưa phân tích xong hoặc phân tích lỗi.
  - Trang chủ: "Bài đã làm" đứng trước thẻ "Thêm đề video"; thẻ này chia hai cột trên màn hình rộng;
    trên điện thoại tên app nằm một dòng, các link xuống dòng dưới.
  - Ô chọn (`select`) dùng chung kiểu với ô nhập; trang thử độ ổn định có dòng "Chưa có lượt thử nào".

## 0.3.0 – Giai đoạn 2: pipeline bằng chứng (25/11/2026)

### Thêm
- Pipeline chạy trên CPU (`src/toeic_grader/pipeline/`), biến mỗi `q<n>.wav` thành
  `evidence/q<n>.json`:
  - đọc WAV, lọc thông cao 80 Hz, phát hiện và bỏ đuôi tiếng bíp lọt vào đầu file;
  - chất lượng tín hiệu: mức tiếng, nền nhiễu, SNR, rè, tỉ lệ có tiếng; cờ `too_quiet`, `clipping`,
    `noisy`, `no_speech`;
  - VAD (webrtcvad): thời gian bắt đầu nói, phần cửa sổ đã dùng, các khoảng lặng; tính lại `overrun_s`
    bằng VAD trên file ghi thêm;
  - ASR faster-whisper `small` INT8 (chỉ CPU), mốc thời gian từng từ, độ tin cậy, nhận diện ngôn ngữ;
  - độ trôi chảy: tốc độ nói, tốc độ phát âm (âm tiết theo từ điển CMU), độ dài chuỗi nói, các lần
    ngừng, ngừng giữa mệnh đề, từ đệm (cận dưới), lặp từ, tự sửa;
  - ngữ điệu (librosa pyin): dải cao độ, đường cuối câu, cờ `possible_monotone`; câu 1–2 thêm chỗ ngắt
    (precision/recall so với `phrase_breaks` và dấu câu) và ngữ điệu danh sách ba mục;
  - phát âm: căn từ với đoạn văn câu 1–2 (`match_rate`, từ đọc sai/bỏ sót/thêm), gợi ý lỗi hay gặp của
    người Việt khi có cặp từ làm bằng chứng;
  - nội dung câu 8–10: đối chiếu `expected_facts` (chuẩn hóa số, giờ, a.m./p.m., chính tả Anh–Mỹ),
    `possibly_wrong` khi nói sai giờ, tín hiệu đính chính khi đề có tiền đề sai.
- Evidence có `metric_definitions` (đơn vị, cách tính), `tools` (phiên bản), `measurement_limits`;
  kiểm tra bằng `schemas/evidence.schema.json`.
- Hàng đợi phân tích nền: phân tích ngay sau khi ghi từng câu (hoặc sau khi nộp, `[pipeline] run`),
  một luồng, ưu tiên thấp, tự giải phóng model khi rảnh. Session chuyển `analyzed` khi đủ 11 câu.
- Lệnh `analyze`, `models download`, `asr-eval` (đo WER, khoảng tin cậy bootstrap, nhận diện ngôn ngữ).
- API `POST /api/sessions/{id}/analyze`, `GET /api/sessions/{id}/analysis`, `GET .../evidence/{q}`.
- Trang xem lại: trạng thái phân tích, transcript, vài chỉ số chính, nút "Phân tích lại".
- Script `scripts/bench_pipeline.py` (thời gian từng bước, RAM đỉnh), `scripts/build_cmu_syllables.py`.
- Migration `0003_analysis.sql`.
- Xóa một bài đang được phân tích: app hủy các câu đang chờ của bài đó và đợi câu đang chạy xong rồi
  mới xóa (Windows không xóa được file đang mở).

### Sửa phần ghi âm (PLAN_PHASE_2 mục 7 và 13)
- Chặn tiếng bíp ngay lúc ghi: worklet chỉ mở cửa sổ trả lời khi mic hết nghe tiếng 1 kHz (tối đa 0,6 s).
- Đồng hồ "Trả lời" chạy theo số mẫu đã thu, nên luôn khớp với file; nhịp đồng hồ các pha khác được
  đánh thức bằng tin nhắn của AudioWorklet, không bị trình duyệt làm chậm khi tab bị ẩn.
- Giữ màn hình sáng (Wake Lock); cảnh báo đỏ khi cửa sổ thi bị ẩn.
- Gửi số liệu chẩn đoán theo từng câu (lệch đồng hồ âm thanh, số giây thu thiếu, nhịp trễ nhất, thời
  gian tab bị ẩn, long task); server gắn cờ `timer_lag`, `tab_hidden`; pipeline dò chỗ gãy theo chu kỳ
  10 ms và gắn cờ `capture_glitch`.
- Đề nghị làm lại câu khi bản ghi bị thu thiếu quá 0,2 s hoặc bị giật nhiều.
- Trang "Thử độ ổn định ghi âm" so ba cách ghi; chọn cách dùng khi thi. Thêm cách ghi ở tần số gốc với
  bộ lọc chống răng cưa của app.
- Giọng đọc câu hỏi: chờ danh sách giọng, ưu tiên giọng cài trên máy, đọc từng câu, thử lại khi không
  bắt đầu được, rồi hiện chữ câu hỏi nếu vẫn lỗi.

### Video đề
- Video bị cắt bớt phần đếm giờ: phím `P` (và `R` cho thời gian đọc tài liệu câu 8) đánh dấu lúc đồng
  hồ trong video bắt đầu; app tự bù cho đủ giờ chuẩn, hoặc dừng video sớm nếu video dài hơn chuẩn.
  Màn hình đánh dấu hiện số giây video có và số giây app bù.
- Khung che đồng hồ in trong video (`timer_mask`); khi thi, app hiện đồng hồ của mình ở đúng chỗ đó.
- Công cụ tạo đề từ video: chụp khung hình làm ảnh câu 3–4 và tài liệu câu 8, chép lời đoạn đề và trả
  lời mẫu bằng Whisper trên máy (bản nháp để sửa), xuất thành gói đề (`manifest.json`, ảnh, file tiếng
  câu hỏi cắt từ video). Trang xem lại hiện lời trả lời mẫu.
- Test video không còn cần `ffmpeg`: video thử được tạo bằng PyAV.

### Thay đổi so với kế hoạch
- Cờ `non_english_suspected` chỉ bật khi xác suất tiếng Việt ≥ 0,5 và lớn hơn tiếng Anh, hoặc hơn 60%
  số từ có `p < 0,3`. Trên bài nghiệm thu, Whisper nhận nhầm tiếng Anh giọng Việt là tiếng Mã Lai
  ("ms", p 0,4–0,74), nên quy tắc "ngôn ngữ khác en với p ≥ 0,5" của kế hoạch báo sai ở 7/11 câu.
- Nền nhiễu tính bằng trung vị (không phải trung bình) công suất các khung lặng.
- Chỗ ngừng được gán vào ranh giới từ gần khoảng lặng nhất, vì mốc thời gian từng từ của Whisper hay
  lấn sang khoảng lặng phía sau.
- File model Silero VAD có sẵn trong faster-whisper không được nạp (`vad_filter=False`).

## 0.2.0 – Giai đoạn 1: thi và ghi âm (24/11/2026)

### Thêm
- Giao diện web HTML/JS thuần: trang chủ, kiểm tra mic, thi gói đề, thi video, đánh dấu mốc, xem lại.
- Ghi âm qua AudioWorklet ở 16 kHz mono; file dài đúng thời gian trả lời (cắt theo số mẫu); mic tắt
  ngoài cửa sổ trả lời; tiếng bíp tạo bằng Web Audio.
- Ghi thêm `grace_s` giây (mặc định 2) sau khi hết giờ vào file riêng; cờ `overrun` kèm số giây nói
  quá giờ (ước lượng theo năng lượng).
- Chế độ video: chỉ phát các đoạn đề, bỏ qua trả lời mẫu và phần chữa bài; xem lại chúng sau khi nộp
  bài. Định dạng `<video>.timing.json` mở rộng SPEC 6.2 (`play`, `sample_answer`, `teacher_review`).
- Đọc câu hỏi bằng giọng en-US của hệ điều hành khi đề không có file mp3.
- Lệnh `serve`, `validate-test`, `session-info`; `init` chép đề mẫu `mock-001` (tự soạn).
- Schema `manifest.schema.json`, `timing.schema.json`; migration `0002_recording.sql`.
- Server FastAPI chỉ nghe 127.0.0.1, kiểm tra `Host` và `Origin`; nút xóa bài.
- Test unit, API và e2e (Chromium + mic giả) cho cả chế độ gói đề lẫn video.

### Sửa sau lần chạy đầu tiên trên Windows (24/11/2026)
- CLI (`toeic-app`, `toeic-mcp`, `toeic-grade`) bị lỗi `UnicodeEncodeError` khi output đi qua pipe hay
  file, vì Windows dùng bảng mã cp1252. Nay stdout/stderr luôn là UTF-8.
- Màn hình "Đánh dấu mốc":
  - Phân biệt bắt đầu/kết thúc theo phím Shift chứ không theo chữ hoa/thường. Trước đây bật Caps Lock
    thì `A`/`Shift+A` (và `T`) bị đảo ngược.
  - Nhận `ư`/`ơ` thay cho `[`/`]` (bộ gõ Telex của Unikey/EVKey đổi hai phím này), và báo khi bộ gõ
    tiếng Việt đang bật.
  - Phím tắt vẫn chạy khi focus đang ở ô tích (trước đây bị bỏ qua cho tới khi bấm ra chỗ khác).
- Phiên bản trong `pyproject.toml` và `__version__` nâng lên 0.2.0 cho khớp changelog.
- Thêm test: CLI chạy được khi output không phải UTF-8; phím tắt màn hình đánh dấu mốc với Caps Lock và
  bộ gõ tiếng Việt.

### Hoàn thiện giao diện (24/11/2026)
- Giữ phong cách cũ (nền trắng ngà, xanh dương làm màu chính, đỏ = đang ghi, vàng đất = chuẩn bị), làm rõ
  thứ bậc chữ, thêm trạng thái hover/focus cho mọi nút, màu bôi đen chữ và vòng focus theo bảng màu.
- Trang chủ: danh sách đề và bài đã làm co giãn được trên điện thoại; bài đã làm hiện ngày giờ, chip
  trạng thái và mã bài; bỏ lồng `<a><button>` (mỗi nút một điểm dừng Tab).
- Màn hình thi: cả thanh trạng thái đổi màu khi "Chuẩn bị"/"Trả lời"; đèn mic thành viên đỏ nhấp nháy
  khi đang ghi; màn hình bắt đầu ghi rõ luật thi.
- Kiểm tra mic: chia 3 bước; kiểm tra xong luôn có nút đi tiếp (trước đây mở từ trang chủ thì không có).
- Xem lại: phần tóm tắt (số câu đã ghi, thời gian trả lời, số câu nói quá giờ); trình phát hiện thời
  lượng (trước đây `0:00 / 0:00`); phần ghi thêm sau giờ chỉ hiện ở câu bị nói quá giờ.
- Đánh dấu mốc: đồng hồ lớn dưới video, 11 nút chọn câu trên một hàng, nhắc tắt bộ gõ tiếng Việt.
- Số thập phân dùng dấu phẩy (`45,0 s`); thêm thuộc tính hỗ trợ trình đọc màn hình (`aria-live`, tab).

### Thay đổi so với SPEC / kế hoạch
- JSON schema nằm trong package (`src/toeic_grader/schemas/`) thay vì `schemas/` ở gốc repo, để app
  đọc được khi cài đặt. Đề mẫu nằm ở `src/toeic_grader/sample_exams/` và được `init` chép vào thư mục đề.
- Đề có thời gian khác chuẩn được đánh dấu bằng trường `"custom_timing": true` trong file đề, thay cho
  cờ `--allow-custom-timing`.
- Dùng `httpx2` thay `httpx` cho test (Starlette 1.10 khuyến nghị).

## 0.1.0 – Giai đoạn 0: khung dự án (24/11/2026)

### Thêm
- Project `uv` (Python 3.12), package `src/toeic_grader`, cấu hình `ruff` và `pytest`.
- Ba entry point: `toeic-app` (lệnh `init`, `config show`, `--version`), `toeic-mcp` và `toeic-grade` (stub).
- `config.toml` validate bằng pydantic: từ chối host khác `127.0.0.1`, từ chối key lạ (kể cả `api_key`), giới hạn tối đa 3 request song song.
- SQLite với migration đánh số và `PRAGMA user_version`; lược đồ `0001_initial.sql` gồm learners, sessions, items, item_grades, session_summaries, api_usage, real_scores; xóa session thì xóa cascade.
- `LICENSES.md`, `config.example.toml`, 27 test.
- Thư mục gói đề là `exams/` (đổi từ `tests/` trong SPEC để không trùng thư mục pytest; đã được duyệt).
