# Lịch sử phiên bản Nhịp TOEIC

Tất cả thay đổi đáng chú ý của **Nhịp — Sổ học TOEIC** được ghi lại tại đây.

## [2.15.1] — 2027-01-02

Bản này chuẩn hoá hệ tài liệu kiến trúc và quy trình **Spec-First** cho người duy trì và trợ lý AI, mở rộng kiểm thử giao diện lên ma trận **26 màn hình PC**, thêm cảm biến tự động chống lệch giữa tài liệu với mã nguồn, và bổ sung thống kê **`pass@k` / `pass^k`** cho bộ eval. Không đổi định dạng dữ liệu học hay chức năng phía người học.

### Tài liệu kiến trúc & Spec-First
- **Hiến pháp & bản đồ sống:** thêm `ARCHITECTURE.md` (sơ đồ C4 Level 1–2, 3 luồng dữ liệu sống, 10 bất biến), bảng điều khiển `docs/README.md` (tách Spec sống, ADR, quy trình và lưu trữ), mẫu Spec 1 trang `docs/SPEC-MAU.md`, hợp đồng HTTP `docs/api-may-chu.md`, sổ tay `docs/van-hanh-va-phat-hanh.md`, và mẫu PR `.github/pull_request_template.md`.
- **Rà soát & đồng bộ tài liệu gốc:** cập nhật `README.md` (số liệu từ điển lõi `11.970`, học tập `150`, Anh–Việt `7.682`, yêu cầu Node `22.13+`, macOS 14+ Apple Silicon), `SECURITY.md` (đúng tên kho `my-tempo`, phạm vi CSP HTTP-only), `AGENTS.md` (rút gọn `6.435 B`, bổ sung quy tắc Spec-First cho mọi mã), cùng hướng dẫn `docs/agent/` và `.agents/agents/`.
- **Gói phát hành:** đưa `ARCHITECTURE.md`, `SECURITY.md`, `docs/README.md`, `docs/SPEC-MAU.md`, `docs/api-may-chu.md` vào gói tải về (`tools/package.mjs`).

### Kiểm thử, Eval & Harness
- **Ma trận 26 màn hình PC:** tập trung toàn bộ viewport PC (từ Zoom `683×384` đến `3840×2160` và Super Ultrawide `5120×1440`) tại `tools/tests/e2e_chung.py`, bỏ các kiểm tra màn hình điện thoại khỏi bộ smoke/E2E.
- **Cảm biến chống lệch `tools/tests/spec.test.mjs`:** tự kiểm Unicode NFC, liên kết/neo `#anchor` (kể cả trong gói zip), số liệu `README.md`, mục lục ADR/agent, đối chiếu hai chiều `(METHOD, PATH)` giữa `tools/server.mjs` với `docs/api-may-chu.md`, khoá chặt 3 ngoại lệ `js/core → js/domain`, và kiểm nhóm `ui` nhẹ trong `engine/pyproject.toml`.
- **Nhóm `ui` nhẹ:** thêm `ui = ["playwright>=1.65.2"]` vào `engine/pyproject.toml` và `engine/uv.lock` (không thêm dependency mới) để kiểm giao diện mà không cần tải `librosa`/Whisper.
- **Eval đa lượt:** bổ sung `passAtK`, `passPowK`, `aggregateRuns`, lệnh CLI `summary` (kèm chống trùng thư mục, kiểm `marker.scenario`, `--k=…`, mã thoát `0/1/3`) vào `tools/evals/grade.mjs` và unit test trong `tools/tests/evals-ket-luan.test.mjs`.

## [2.15.0] — 2027-01-02

Bản này thêm từ điển Anh–Việt dùng được khi không có mạng, ngăn kéo tra nhanh kèm câu báo thật, lá chắn phụ đề và cụm bài cho Chép chính tả, giờ luyện chỉnh từng phút cho từng Part, dáng đi riêng cho mỗi linh vật, và sửa một lỗi an toàn dữ liệu của bộ cài Windows.

### Từ vựng và Từ điển
- **Từ điển Anh–Việt trên máy** (`data/tu-dien-vi.js`): nghĩa Việt cho 7.682/11.970 từ (Wiktionary, CC BY-SA 4.0) và 4.318 cặp câu song ngữ (Tatoeba, CC BY 2.0 FR), không cần mạng.
- **Ngăn kéo tra nhanh:** tra, dán, sửa và lưu từ ngay tại chỗ; mở Oxford, Cambridge, Merriam-Webster hoặc Merriam-Webster Learner's trong đúng một cửa sổ nhỏ dùng chung.
- **Ví dụ thật từ báo:** chọn một trong 10 nguồn báo, cũng chỉ mở một cửa sổ; dán đoạn báo vừa chép để đọc và dùng làm ví dụ.
- **Dán một chạm:** quay lại Nhịp sau khi chép thì có nút **Dán & điền ngay** (Nhịp chỉ đọc bảng nhớ tạm khi bạn bấm); nháp của từng từ được giữ tới khi đóng thẻ trình duyệt.
- **Tải câu báo thật** qua máy chủ Nhịp (`/api/news`): VOA Learning English, Global Voices, Wikinews, kèm tác giả, giấy phép và liên kết gốc. Có khoá riêng trong `du-lieu/.guardian-key` thì thêm The Guardian (chỉ xem, không lưu).
- **Gợi ý dịch máy** (`/api/translate`, MyMemory): chỉ gửi câu đi khi bạn bấm, ghi rõ là gợi ý máy và không tự lưu.
- Mở hay đóng đoạn trích, huỷ tải câu báo không còn đưa tiêu điểm về nút Lưu, nên bấm `Enter` lần nữa không lưu nhầm thẻ. Trang **Nguồn và giấy phép** ghi đủ các nguồn mới.

### Chép chính tả
- **Lá chắn phụ đề:** tắt phụ đề của YouTube và của video có phụ đề nhúng chắc hơn; đề nghị tiện ích dịch, sửa chính tả đừng chen vào ô gõ. Nút **Che dải phụ đề** che đáy khung YouTube tới khi bạn kiểm tra câu.
- **Dò tiện ích chen vào** (Grammarly, LanguageTool, Google Dịch, eJOY, Language Reactor, Immersive Translate): chỉ báo và chỉ cách tắt, không đụng tới tiện ích; thông báo hiện muộn không đẩy khung video.
- **Cụm bài:** gom nhiều bài thành một danh sách học liền, có gợi ý cụm, bài tiếp theo và tự sang bài tiếp.
- **Gộp và tách bài:** gộp các bài cùng video thành một bài có các phần, tách lại được; tiến độ, ghi chú và lỗi sai đi theo từng câu.

### Linh vật
- Sửa xem trước báo thức bị vỡ hình hoặc không thấy hình, và Bơ, Bưởi, Mật đứng yên trong Cài đặt.
- Tám con vật có tám dáng đi riêng, đi tuần qua lại và đáp đúng đích, không vọt quá khoảng đi; tránh đậu lên nút, kể cả nút đang tắt.

### Luyện đề Nghe và Đọc
- Đặt giờ luyện **từng phút (1–180)** cho từng Part 1–7 và cho cả cụm Part; có nút **Về giờ chuẩn** và nhớ số phút theo đề. **Thi thật** giữ nguyên giờ và vẫn tĩnh hoàn toàn.

### Bộ cài Windows
- **An toàn dữ liệu khi gỡ Nhịp:** trước khi chuyển dữ liệu học vào Thùng rác, trình gỡ nhận ra cả thư mục có đường dẫn quá dài (trước đây bị bỏ sót, Windows có thể xoá hẳn) và giữ nguyên dữ liệu tại chỗ.
- Gói cài kèm sẵn từ điển Anh–Việt.

## [2.14.0] — 2027-01-01

Bản này nâng cấp toàn diện luồng học từ vựng và từ điển (Hướng B, 4 pha + lô thử 50 từ nghĩa Việt), nâng cấp mô hình nghe bài nói Whisper (`large-v3-turbo`, bỏ lặp encoder) và giọng đọc offline Kokoro-82M (`q8f16`), đồng thời audit và căn chỉnh thẳng hàng giao diện, viền, chiều cao điều khiển và lời thoại trên toàn ứng dụng.

### Audit & căn chỉnh giao diện (UI/UX)
- **Hết tràn ngang và che nút trên điện thoại:** sửa tab **Bài đã làm** (`#/sw?tab=attempts`) tràn ngang khi có tên đề dài ở 375 px; chừa đáy cho **Chép chính tả** để nút tra nổi không che nút **Bỏ qua**; giữ đầu khối từ điển 1 hàng; tự cuộn tab **Hay sai** vào khung nhìn; sắp lại khối chọn mô hình Whisper đúng thứ tự `ô chọn → mô tả → nút`.
- **Viền, thẳng hàng và chiều cao điều khiển đồng nhất:** bỏ viền kép ở khối sao lưu đồng bộ và viền `fieldset` mặc định ở Khám từ; bỏ nền vàng chói của chữ tô ở màn Làm quen; căn thẳng hàng logo, nút `+`, tiêu đề thẻ cùng hàng, Bản đồ phủ TOEIC, nút `⋯` thẻ đề, ô tick và 3 số KPI; sửa khe 0 px ở ô API key và bảng đường dẫn Nói & Viết; đồng bộ chiều cao ô nhập/ô chọn/nút cùng hàng và nâng vùng chạm cảm ứng trên di động.
- **Sáng/tối và lời thoại thân thiện:** làm rõ trạng thái mục đang chọn trong thanh phụ và nhóm lọc ở nền tối; sửa chú thích thang điểm Speaking câu 1–2 (`0–6`), cộng khớp số thẻ ở Ôn tập, làm rõ nhãn `Từ đến hạn hôm nay`, bỏ nút `Nghe lại` trùng ở Chép chính tả và thống nhất dùng `Sao chép` xuyên suốt.

### Mô hình nghe bài nói và giọng đọc
- **Cài đặt → Nói & Viết** chọn và tải được mô hình nghe (Whisper), thêm `Medium` và `Large v3 Turbo` (~1,6 GB, riêng mô hình dùng ~2 GB RAM); mặc định vẫn là `Small`. Lựa chọn lưu vào `config.toml`, áp dụng cho lượt phân tích tới.
- Nghe bài nói chỉ chạy encoder một lần cho cả nhận ngôn ngữ và chép lời.
- Giọng Kokoro-82M có thêm bản `Q8F16` (~86 MB), được chọn sẵn khi tải; vẫn chọn được `FP16` (~158 MB) và `INT8` (~91 MB).
- Sửa: đọc sai từ vay mượn có dấu (`résumé`, `café`, `entrée`…).

### Từ điển học tập TOEIC (lô thử 50 từ `v7-4`)
- Bổ sung 50 từ TOEIC tần suất cao (13 từ mẫu công sở + 37 từ TSL hạng 1–123) kèm nghĩa tiếng Việt, câu ví dụ ngữ cảnh TOEIC, cụm từ đi kèm và lưu ý sử dụng vào `data/tu-dien-hoc-tap.js` (tổng 150 từ, 274 câu ví dụ; 0 lỗi GDEX).

### Ngày thi, phím nghe và hỗ trợ đọc (Pha 4)
- Còn không quá 30 ngày tới ngày thi thì bớt thẻ mới (7 ngày cuối: không thêm), đưa từ sai và từ khó lên trước, có mẫu lọc **Lỗi hay gặp**; nút **Tắt điều chỉnh** và công tắc trong Cài đặt.
- Phím nghe một tay `A` `S` `D` `Q` (kèm bốn nút) ở chép chính tả, đọc theo và xem lại đề; không có khi thi.
- Hỗ trợ đọc ở tab Bài học và khi xem lại Part 6, 7: gạch chân theo độ quen, dấu `1T`, ngắt cụm `/` (mặc định tắt).
- Trang Tiến độ có thẻ **Tốc độ phản xạ**.
- Sửa: nút nghe đè câu trắc nghiệm trên màn thấp; chỗ lệch khi từ có nhiều cách viết; nhãn lần quay lại cuối; lời giải lặp chữ.

### Ba tầng luyện từ và ô gõ (Pha 3)
- Từ đã nhớ được từ 7 ngày có thêm thẻ **Chọn từ cho câu** (1 trong 4 từ cùng loại và dạng, kèm dòng **Ý cần**, lý do từng phương án, nút **Tôi đoán** và **Câu này có hai đáp án đúng**); từ 14 ngày có thêm thẻ **Gõ từ**. Mỗi tầng có lịch riêng, không đổi lịch thẻ chính; tối đa 10 thẻ tầng mới mỗi ngày.
- Ô gõ nhắc khi bộ gõ tiếng Việt đang bật, chỉ chỗ lệch (gạch ngang chữ thừa, gạch chân chữ thiếu) và cho thử lại một lần; nút gợi ý **Teach Me** 2 nấc.
- Quên thì lần gặp lại trong lượt hỏi dễ hơn một nấc (gõ → chọn 4 → lật điền từ), tối đa 3 lần mỗi thẻ.
- Chi tiết từ có nút **Tôi cần dùng từ này khi Nói/Viết** (mở thẻ gõ sớm hơn). Cài đặt → Ôn tập có thêm 3 công tắc.
- Chính tả Anh–Mỹ được mở rộng (trích openai/whisper, giấy phép MIT) cho ô gõ và chép chính tả.

### Bản đồ phủ TOEIC và gợi ý từ sau bài (Pha 2)
- Trang Từ vựng có **Bản đồ phủ TOEIC** (TSL, BSL; bốn nhóm), **Thăm dò 2 phút** và **Học 5 từ TSL tiếp theo**.
- Màn kết quả phòng thi, bài làm và chép chính tả có khối **Gợi ý từ từ bài này**: duyệt từng từ hoặc cặp diễn đạt; thẻ đã có giữ nguyên lịch ôn.
- Sửa: tiêu điểm trong ô tra và hộp Thêm từ sau khi tra trực tuyến; "Thêm từ này" từ thẻ Merriam-Webster giữ câu đang đọc và cụm; đóng hộp còn câu dán thì hỏi; nút cảm ứng đủ 44 px.

### Từ điển và Thêm từ làm lại
- Kết quả tra chia bốn tầng: đầu thẻ, tối đa 3 nghĩa (mở tới 6), câu trích, phần Mở rộng. Công tắc **Việt / Anh** chọn thứ tiếng điền vào ô Nghĩa.
- Chọn nghĩa thì điền cả Ví dụ và phiên âm; ô bạn tự gõ được hỏi một lần (**Thay hết / Chỉ điền ô trống / Huỷ**), Hoàn tác trong 8 giây.
- Dán câu và link từ báo; thêm câu trích GOV.UK (OGL v3.0). Có khoá riêng thì xem thẻ Merriam-Webster (chỉ xem, không lưu).
- **Đổi phím ở hộp Thêm từ:** `Enter` giờ lưu rồi đóng; `Ctrl+Enter` lưu rồi thêm từ khác.
- Chi tiết từ gọn lại; bỏ nút Merriam-Webster và dải liên kết lặp, bỏ nút "Thêm vào ghi chú".
- Bản Learner's của Merriam-Webster chuyển sang `britannica.com/dictionary/`.

### Tra một chạm và ôn từ (Pha 1)
- Bôi đen 1–4 từ tiếng Anh hiện một nút **Tra**: ô tra tại chỗ cho nghĩa, phiên âm, lưu bằng `Enter`, đánh dấu "Đã biết" bằng `K`. Tắt ở Cài đặt → Ôn tập → Cách học từ.
- Từ mới được làm quen trước khi hỏi; mỗi từ một kiểu thẻ mỗi ngày; thẻ trễ nhiều thì tạm dừng thẻ mới và chỉ đưa 20 thẻ trễ lâu mỗi ngày.
- Thêm Chế độ Nghỉ, Ngày nhẹ, Từ khó (`H`), Cho nghỉ (`N`), Ôn lọc tạm, trang khám từ hay quên, tách nghĩa thành thẻ riêng.
- **Quay về bản Nhịp cũ:** khôi phục bản sao lưu bằng Nhịp cũ trên máy chủ sẽ **mất danh sách từ "Đã biết"** (`knownWords`). Thẻ và lịch ôn còn nguyên.

### Cần biết khi cập nhật
- **Chấm nhầm khi ôn thẻ thì hoàn tác được:** nút Hoàn tác hoặc phím `Z`.
- **Nhập gói đề, gói sách:** Nhịp nói rõ gói mới, giống hệt, mới hơn hay cũ hơn bản đang có, có thẻ tiến độ ba bước, và xoá được bản cũ trong Cài đặt → Dữ liệu.
- **Xoá gì cũng hỏi trước**, nêu tên và số lượng sẽ mất; nút sẵn là Huỷ.

### Chia đoạn video thi Speaking
- Nhận thêm bíp hai tần số, tiếng chuông, bíp chìm trong tiếng ồn; nhạc nền không còn bị coi là bíp.
- Mất một hai bíp, video bỏ phần chuẩn bị hoặc rút ngắn thì các câu khác vẫn đúng chỗ.
- Video thiếu bíp: máy nghe lời dẫn "Begin preparing now", "Begin speaking now" để tìm chỗ bắt đầu (dùng mô hình nghe chữ đã tải, mất vài phút).
- Không chắc thì nói câu nào cần xem lại và không tự lưu.

### Học từ mới và ôn tập
- CSV của Excel (Windows-1258, UTF-16) đọc đúng tiếng Việt; tệp ảnh hoặc Excel đổi đuôi bị từ chối kèm cách sửa; nhận dấu ngăn `|`.
- Tra trực tuyến hiện ngay phần trên máy, có Huỷ và Thử lại khi mạng yếu.
- Nói rõ còn bao nhiêu thẻ mới chờ, cho học thêm ngay; tải lại trang giữa lượt thì có "Ôn tiếp"; để qua nửa đêm tự sang lượt mới.
- "Dùng nghĩa & VD", "Lưu & thêm từ khác", gõ Telex rồi Enter, số thẻ đến hạn giữa các màn: sửa cho đúng.

### Luyện nói và luyện viết
- Câu trả lời ngắn mà rõ ("Yes, I do.") được chép lời; bản ghi im lặng không còn bị chấm bừa.
- Kiểm tra mic phân biệt giọng nói với tiếng nền, báo khi mic bị rút; hai cửa sổ cùng mở mic thì báo.
- Hai cửa sổ cùng viết một đề không đè mất chữ của nhau; "Mr.", "a.m." không bị tính là hết câu; nhận đúng dạng từ bất quy tắc và từ ghép; câu 6, 7 để email cạnh ô viết.

### Mở nhiều cửa sổ, mạng yếu
- Mở từ sáu cửa sổ trở lên không còn treo; cửa sổ còn mở gửi thay phần chưa lưu của cửa sổ đã đóng.
- Hai cửa sổ cùng làm một bài thì gộp đáp án; ghi chép, câu chép chính tả đang gõ được giữ khi tải lại trang.

### Giao diện
- Từ dài không làm trang tràn ngang; linh vật và nút nổi không che chữ, nút chấm; nhiều nhất ba thông báo cùng lúc.
- Chi tiết: `docs/thu-nghiem/2026-12-29-qa/`.

### Linh vật
- **Tám con bỏ quần áo, đạo cụ, tròn trịa hơn:** không còn khăn, mũ, yếm, vòng cổ, trống, đàn; giữ nguyên gương mặt, biểu cảm và cử động. Khung báo thức dựng lại theo hình mới.

### Mười một lỗi nặng của đợt rà giao diện 30/12
- **Không mất chữ:** Ctrl S ở Ghi chép giữ nguyên chế độ Viết và con trỏ; nút X và lệnh Ctrl K hỏi trước khi bỏ chữ đang gõ trong bảng trượt; Esc nhiều lần không đóng mất sơ đồ.
- **Bấm là ăn:** linh vật nấp khi ôn thẻ, làm bài; hộp hỏi đang mở thì Ctrl K không mở bảng lệnh phía sau; menu thả luôn nằm trọn trong màn.
- **Thấy đề ngay** ở Windows phóng 150%: phòng Speaking, Writing và phòng thi dành thêm chỗ cho đề; bài làm từng câu không còn khuất sau thanh đầu trang.
- **Bài đã làm:** danh sách bài đứng trước bảng tổng quan nên không bị đẩy đi khi điểm về.
- Chi tiết: `docs/thu-nghiem/2026-12-30-giao-dien/`.

## [2.13.0] — 2026-12-28

Bản này nâng cấp toàn bộ 8 linh vật theo tạo hình mới mềm mại, đáng yêu hơn (thay gấu trúc Măng bằng chú gấu nâu bự Mật), dựng lại 32 khung báo thức Windows, vá lỗi toàn kho mã từ đợt audit 644 tệp, và tinh gọn chú thích mã nguồn.

### Linh vật & khung báo thức Windows
- **Thay gấu trúc (Măng) bằng gấu nâu bự Mật (`gaunau`):** khăn cổ xanh lá cài mặt giọt mật ong, cảnh rừng thu & hũ mật ong, tiếng kêu riêng (`keu-gaunau.wav`), tự chuyển cài đặt cũ `gautruc` sang `gaunau` để không mất lựa chọn.
- **Nâng cấp tạo hình cả 8 linh vật** theo concept đã duyệt: tỉ lệ đầu–thân tròn kiểu *mochi*, mắt long lanh nhiều đốm sáng, má đào gạch bóng, viền ấm nổi rõ cả sáng lẫn tối.
- **Sửa lỗi chuyển động & dựng lại 32 khung báo thức bằng Playwright/Chromium thật** (tổng 5,67 MB, 0 lỗi): sửa đảo duration/delay dáng ăn mừng của `capy`, sửa hướng quay tai cụp (`cup`) khi ăn mừng ở bộ khung `xuong`, và đồng bộ byte `danh-sach.json`/`danh-sach.js`.

### Vá lỗi toàn diện (Audit 644/644 tệp mã nguồn)
- **An toàn dữ liệu & đồng bộ:** chặn ghi đè `nhip.db` bằng dữ liệu trống khi `/api/state` lỗi tạm (401 tự `reauth()` 1 lần), giữ `setLog` cho thẻ còn sống khi merge 3 chiều outbox, khoá `w.edits` trong `dictation-new.js` theo `segKey` để không ghi đè câu trùng chữ, gắn token chống ghi chéo đề ở `exam-transcribe.js`, dọn timer `exam.js` và listener `alarm.js`/`sw-speaking-practice.js`.
- **Bảo mật & độ bền công cụ (`tools/`, `Cai-dat-Noi-Viet.cmd`):** dừng ngay khi sai SHA-256 lúc cài, khoá `explain --missing --out` trong dự án, chặn zip-slip Windows (`dict-build.mjs`), giới hạn spin lock & chuẩn hoá `--data` (`alarm.mjs`), kiểm MIME & khoá ghi sau `exiter.sealed()` (`server.mjs`), sửa ReDoS tuyến tính (`pdf.mjs`), chặn OOM/stack overflow (`xlsx.mjs`, `docx.mjs`, `pptx.mjs`), kiểm CRC-32 (`zip.mjs`), chặn khoá `Object.prototype` (`schema.mjs`, `dictation-engine.js`, `vocab.js`), sửa `sniff()` phụ đề JSON > 30 KB (`subtitles.js`), `media-info.mjs`, `exam-pack.mjs`, `learner-dict.mjs`, `alarm-task.mjs`.
- **Bộ máy Nói & Viết (`engine/`):** loại `TOEIC_ENGINE_KEY` khỏi env tiến trình con, fail-closed khi `engine_key` rỗng, chặn path traversal ở `export_pack()`/`restore()`, thêm `ignoreconfig: True` cho `yt-dlp`, file lock liên tiến trình cho timing, rollback `q*.png` ở `save_writing_exam`, tự lùi an toàn khi thiếu Silero VAD trên Windows, lọc `unheard`, gộp khoảng lặng chồng lấn `fluency`, chặn `NaN`/`Inf` và trả lỗi gọn cho `POST /api/exam/export`.
- **Kiểm thử & tinh gọn chú thích:** sửa các test lỏng/rò tài nguyên trong `tools/tests/` và `engine/tests/`, bổ sung test hồi quy cho toàn bộ lỗi nghiêm trọng, và dọn gọn khối comment dài/tham chiếu kế hoạch cũ trên toàn bộ kho mã.

## [2.12.0] — 2026-12-28

Bản này rà soát sửa lỗi toàn diện trên lõi ứng dụng, giao diện và bộ máy Nói & Viết, nâng cấp Chép chính tả & Đọc theo (Shadowing), thêm 5 hành động kèm âm thanh Web Audio cho linh vật, và làm gọn cửa sổ tra từ điển để đọc thoải mái và tắt nhanh hơn.

### Chép chính tả & Đọc theo (Shadowing)
- **Co rút 2 chiều ở cả 3 chế độ** (`Gõ hết`, `Chữ cái đầu`, `Điền khuyết`): hỗ trợ dạng co rút mở rộng (`I'm`, `aren't`, `John's`, `The train's late`, `Daniel's`, `how'd`, `c'mon`, `'cause`, `'til`, `outta`, `coulda`, `ive`, `wouldve`…), vẫn giữ nguyên quy tắc từ chối từ mơ hồ (`its`, `well`, `ill`, `were`, `id`, `wed`, `shed`, `hell`, `shell`).
- **Tách câu mềm theo dấu kết câu:** nới dung sai mềm (vd. câu 21 từ ở ngưỡng 20, hoặc 40 từ gồm 18 + 22 từ được giữ trọn câu), ưu tiên cắt theo khoảng nghỉ và dấu câu cân đối.
- **Đọc theo (Shadowing) vào thẳng từ màn giới thiệu:** thêm chế độ ẩn lời thoại (nhại mù), lặp câu, nghe & ghi song song, so sánh bản ghi với mẫu, và thu dọn bộ nhớ bản ghi an toàn khi rời trang.

### Linh vật 5 hành động & âm thanh Web Audio
- **5 hành động có thể gọi từ menu chuột phải hoặc Cài đặt:** Dạo, Biểu diễn, Mừng, Đùa, Ngủ trưa (kèm xem trước từng hành động trên thẻ chọn con vật).
- **Tổng hợp âm thanh bằng Web Audio API** riêng theo từng loài (không cần gọi mạng, chạy tốt ở `file://`, có âm dự phòng), sửa dáng `ring`/`snooze` mượt hơn và tự thu dọn dáng khi linh vật ở trạng thái tĩnh.

### Cửa sổ tra từ điển gọn vừa đủ & dễ tắt
- **Độ rộng đọc thoải mái, chiều cao vừa phải:** cửa sổ tra từ điển rộng tối đa 540 px (`calc(100vw - 32px)` trên màn hẹp), chiều cao giới hạn `min(74dvh, 620px)` có thanh cuộn mượt bên trong, không tràn mép trên điện thoại.
- **Nút Đóng (`× Đóng`) lớn, rõ ràng và neo dính trên đầu cửa sổ** khi cuộn nội dung dài (vùng bấm ≥ 36×36 px), vẫn đóng nhanh bằng `Esc` hoặc bấm ra ngoài.

### Rà soát sửa lỗi & dọn mã (Audit)
- **Đồng bộ, lưu trữ & máy chủ:** sửa 3-way merge outbox giữ bản gốc khi thử lại, tự xin lại phiên (`reauth`) cho `files.get`/`files.all` khi gặp 401, sửa khóa reset/replace, ghi tệp nguyên tử, TOML và popup báo thức.
- **Giao diện & trợ năng (a11y):** sửa lỗi mic/audio/form, rà soát CSS di động/hover/focus-visible và loại bỏ mã/quy tắc thừa.
- **Bộ máy Nói & Viết (`engine/`):** sửa lỗi phụ đề, khóa chấm bài, chuẩn hóa số tiền, đánh giá phát âm và dọn chú thích cũ thừa trên toàn kho mã.

## [2.11.0] — 2026-12-27

Bản này thêm một bạn đồng hành đi dạo trong Nhịp, báo thức học có nhạc trên Windows, nút Thoát Nhịp sao lưu xong mới tắt, và đổi màu màn Luyện cho dịu mắt.

### Cần biết khi cập nhật
- **Mở Nhịp lên sẽ thấy một con vật nhỏ đi dạo trên trang.** Không thích thì bấm chuột phải vào nó, chọn **Tắt linh vật**; bật lại ở Cài đặt → Linh vật.
- **Báo thức học mặc định tắt.** Chỉ có trên Windows, bật ở Cài đặt → Báo thức học.
- **Màn Luyện đề đổi sang màu của Nhịp** (nền kem, thanh xanh mòng két). Thi thật giữ nguyên màu như máy thi.

### Linh vật đi dạo
- Tám con để chọn: Két (vịt), Mun (mèo), Bơ (chó corgi), Bông (thỏ), Tuyết (cánh cụt), Bưởi (capybara), Cốm (ếch), Măng (gấu trúc). Nó đi và nhảy trên mép các thẻ của trang; cuộn thì theo thẻ.
- **Kéo thả** nó sang chỗ khác để tập trung học: nó ngồi yên ở đó cho tới khi bạn chọn Đi dạo tiếp. Bấm vào nó để nghe tiếng kêu.
- **Bấm chuột phải** (hoặc chạm giữ) để cho ngồi yên, cho ngủ, đổi con khác, ẩn tới ngày mai hoặc tắt hẳn. Cài đặt có đủ các lệnh đó, thêm cỡ và tiếng kêu.
- Nó tự tránh nút bấm và ô gõ, và nấp hẳn khi Thi thật, trong phòng Nói & Viết, lúc ghi âm và khi in. Để chuyển động Nhẹ hoặc Tắt thì nó ngồi yên.
- Không có điểm thưởng, không nhắc nhở, không trách.
- **Muốn thêm con mới:** trợ lý AI nào cũng tạo được từ một bản mô tả ngắn, trong thư mục mã nguồn (`docs/agent/tao-linh-vat.md`).

### Báo thức học (Windows)
- **Tới giờ, linh vật hiện ở góc phải dưới màn hình** kèm một câu nhắc và nhạc, kể cả khi bạn đã đóng Nhịp. Nó không chen vào chỗ bạn đang gõ.
- Bấm **Học ngay** để mở thẳng phần ôn nhanh, **10 phút nữa** để hoãn, ✕ để thôi hôm nay. Bấm nút loa hoặc bấm vào linh vật là tắt nhạc.
- Chọn giờ, ngày trong tuần, linh vật, một trong tám bản nhạc (hoặc không nhạc), độ to và câu nhắc. Có **Nghe thử** và **Reo thử ngay**.
- **Biết im lúc cần:** khi bạn đang thi, ghi âm, nghe băng, xem video, đang học, hoặc hôm nay đã học đủ. Màn hình đang chiếu toàn màn hình thì đợi.
- Máy tắt hoặc đang ngủ thì không reo đúng giờ; mở máy lại trong khoảng một giờ thì linh vật vẫn hiện, không kèm nhạc.
- Gỡ Nhịp là gỡ luôn lịch báo thức.

### Nút Thoát Nhịp
- **Khác → Thoát Nhịp** (cũng có ở Cài đặt → Dữ liệu và bảng lệnh Ctrl + K): lưu nốt phần đang gõ ở mọi cửa sổ Nhịp, sao lưu, rồi mới tắt. Xong thì ghi rõ đã sao lưu tệp nào, ở đâu.
- Sao lưu hỏng thì Nhịp không tắt, nói lý do và hỏi bạn thử lại hay vẫn thoát. Đang chấm bài, soạn bài bằng AI hoặc gõ dở câu chép chính tả thì báo trước.
- Hai cửa sổ cùng sửa một ghi chép: phần gõ dở ở cửa sổ kia được lưu thành bản riêng, không mất chữ.

### Luyện đề
- Màn Đáp án và Xem lại tô lại nền xanh, đỏ cho câu đúng, câu sai (bản trước bị mất màu này).

## [2.10.0] — 2026-12-26

Bản này đổi phòng thi cho giống máy thi thật, thêm nhiều cách luyện và xem lại đề, đổi sang phông Be Vietnam Pro, và sửa hơn 150 lỗi tìm được khi thử từng trang trên máy Windows thật.

### Cần biết khi cập nhật
- **Phòng thi đổi chỗ các nút:** Review, Back, Next ở góc phải dưới; Dừng, Nghe lại, tốc độ (khi Luyện) ở giữa thanh dưới; làm cả đề thì số câu đếm từ 1 tới 200, không đếm lại từ 1 khi sang Reading. Lần thi đang làm dở vẫn làm tiếp được.
- **Chuỗi ngày học có thể tăng:** ngày bạn làm bài Nói & Viết nay cũng được tính, ở chuỗi ngày, ô Tuần này và số ngày có học.
- **Bài luyện Nói & Viết chỉ vài câu không còn hiện điểm 0–200.** Bài làm và nhận xét giữ nguyên.
- **"Điểm gần nhất" có thể đổi:** nay lấy đề bạn làm sau cùng, trước đây lấy đề có ngày thêm vào sổ muộn nhất. Điểm của từng lần thi giữ nguyên.
- **Luyện vài Part không còn ra điểm 10–990**, chỉ ghi số câu đúng. Điểm của những lần luyện như vậy từ bản trước cũng thôi hiện, và điểm của lần thi đủ đề hiện lại. Bài làm và điểm bạn tự gõ giữ nguyên.
- **Số ngày đã học có thể giảm:** cài một gói đề không còn bị tính là đã học vào ngày ghi trên gói.
- **Bài chép chính tả tạo từ Part 3, 4 trước bản này** dùng nhầm băng đọc câu hỏi. Tab Chép chính tả của buổi học gắn nhãn "Nghe nhầm băng" để bạn tạo lại.
- **Đề Speaking từ video đã đánh dấu trước đây giữ nguyên mốc cũ.** Muốn nhận cách đánh dấu mới (câu 8, câu 5–10) thì mở trang đánh dấu của đề đó và bấm gợi ý lại.
- **Tổng kết 7 ngày có thể tăng:** nay tính thêm số phút ước lượng của bài Nói & Viết.

### Phòng thi giống máy thi thật
- **Listening chia đôi màn** như hệ thống thi thử trên máy của IIG: ảnh gọn ở bên trái, các ô (A)–(D) có vòng tròn chọn xếp dọc ở bên phải. Ảnh Part 1 không còn chiếm hết màn và đẩy đáp án xuống dưới; cả câu nằm trong một màn, không phải cuộn.
- Part 3–4 có hình thì hình đứng yên bên trái, ba câu cuộn riêng bên phải.
- **Mark item for review** ở góc trái dưới, **Review, Back, Next** ở góc phải dưới. Thanh trên ghi số câu trên cả đề ("Question 147 of 200"; Luyện một phần thì đếm trong phần đó) và số câu đã trả lời. Nút chỉ có khi Luyện (Dừng, Nghe lại, tốc độ) gom ở giữa thanh dưới.
- **Điện thoại và cửa sổ hẹp:** thanh trên tự xếp thành hai hàng, thanh âm lượng không đè lên nút Thoát; trình đọc màn hình vẫn đọc đủ nhãn.
- Sửa dòng trạng thái băng: không còn dính vào tiêu đề câu và không kẹt ở "Nghỉ 0 giây" khi băng đã sang câu mới; thông báo có bài mới không còn hiện đè lên phòng thi.

### Luyện đề và Xem lại
- **Màn Xem lại có lưới số câu:** ô xanh là đúng, đỏ là sai, nét đứt là bỏ trống, có chấm ở câu đã đánh dấu; bấm ô là tới câu đó. Lọc được theo Part, kết hợp với Sai, Bỏ trống, Đã đánh dấu. Đoạn văn Part 6–7 chỉ in một lần cho cả cụm câu.
- **Sửa được lời giải** của từng câu ngay ở Xem lại. Bản sửa lưu trên máy bạn, có nhãn "Bạn sửa", hiện cả trong Sổ lỗi sai và không mất khi lớp cập nhật bài.
- **Khi Luyện:** chọn nhiều Part cùng lúc; gạch loại đáp án (nút Loại hoặc phím X, không đổi điểm); băng nghe có tốc độ 0,75, 1, 1,15 và nút Lùi, Tiến 5 giây; lời thoại mở ra sau khi bạn chọn đáp án. Thi thật giữ nguyên như ngày thi.
- **Đề thiếu lời thoại hoặc chữ:** dán chữ vào ngay ở Xem lại, xem trước rồi điền. Chữ đã có và đáp án không đổi. Cần mở Nhịp bằng biểu tượng Nhịp TOEIC.
- **Nhờ máy chép lời thoại:** câu nghe có băng mà thiếu lời thoại thì ở Xem lại có nút để máy nghe và chép đúng đoạn đó, chạy ngay trên máy bạn. Chữ chép ra ghi rõ "Máy chép, có thể sai tên riêng và số" cho tới khi bạn nghe lại và xác nhận; lời thoại thật của đề luôn được ưu tiên. Cần bộ máy Nói & Viết và mô hình nghe chữ (khoảng 480 MB, tải một lần); Nhịp không tự tải.
- Danh sách câu sai hiện luôn lời giải và lời thoại; thẻ đề có dòng nói Thi thật khác Luyện chỗ nào; câu Part 1–2 có dòng nhắc "Chỉ nghe".
- **Dừng sớm khi Làm từng câu:** còn câu trống thì Nhịp hỏi "Còn N câu chưa làm" trước khi kết thúc.
- **Khi Luyện:** Nghe lại phát đúng băng của câu đang xem; băng của Part sau chờ bạn bấm Tiếp tục; lời thoại mở khi đã trả lời đủ các câu của cụm; trộn Part nghe với đọc thì đồng hồ chỉ chạy cho phần đọc.
- **Part 3–4:** đã đủ ba đáp án mà bấm thêm phím chữ thì đổi câu vừa trả lời, không đổi nhầm câu đầu.
- **Sổ lỗi sai** ghi ngày bạn làm bài và xếp lỗi mới nhất lên đầu. Câu đọc bỏ trống khi hết giờ ghi là "Thiếu thời gian". Lịch hiện bài thi ở ngày bạn đã làm.
- **Tiến độ xếp đề thi thử theo lúc bạn làm:** điểm gần nhất, biểu đồ và bảng điểm dùng ngày làm, không dùng ngày của gói đề.

### Từ điển Hình ảnh
- **Tìm từ ra đúng từ trước:** gõ "office" thì *office* đứng đầu, rồi mới tới từ chỉ có chữ đó trong ví dụ. Ghi đủ số từ khớp và có nút **Hiện thêm**. Từ sách in gộp như "(hand)rail" gõ "handrail" cũng tìm thấy.
- Gõ liền "email", "xray" cũng ra e-mail, x-ray. Bấm một kết quả rồi Back thì về đúng số thẻ và chỗ cuộn.
- **Sách 4800 từ:** không vẽ thêm mũi tên chồng lên mũi tên in sẵn trong sách; chọn một từ thì đúng vật của từ đó sáng lên, phần tranh còn lại chỉ tối nhẹ.
- **Sách Oxford:** đường gấp khúc thay bằng một nét cong mảnh, dừng cách hình một khoảng nhỏ. Chỉ vẽ khi đường ngắn và không đi qua chữ, số hay hình của từ khác; hình ở xa thì ô chữ, hình và số cùng sáng để chỉ chỗ.
- **Đổi từ êm hơn:** chỗ cũ tắt dần trong khi chỗ mới sáng dần, nét nối chạy từ chữ tới hình; trang không còn chớp sáng. Mức chuyển động "nhẹ" và "tắt" vẫn được tôn trọng.
- Viền của từ Oxford ôm trọn cả dòng nghĩa và vừa đúng bề rộng chữ; bỏ nhãn tên từ đè lên chữ bên cạnh.

### Nói & Viết
- **Luyện nối tiếp nhiều đề:** chọn 2–10 đề Speaking hoặc Writing ở thư viện rồi làm lần lượt. Phòng luyện ghi "Đề 2 trên 5"; nộp xong bạn bấm Sang đề tiếp theo hoặc Dừng ở đây, Nhịp không tự nhảy. Rời trang rồi quay lại vẫn làm tiếp được, tới khi đóng thẻ trình duyệt.
- **Danh sách đề lên đầu trang;** phần thêm đề gọn thành nút Thêm đề. Kéo thả tệp vào bất cứ đâu trên trang đều nhận.
- Đổi tên, Xuất gói đề, Tách đề, Xoá đề nằm trong menu Khác của mỗi đề, xa nút Làm bài. Nút bị mờ có dòng lý do ngay bên dưới.
- **Chữ dễ hiểu hơn:** "mốc" thành "chỗ bắt đầu câu"; có lời giải thích ngắn bộ máy Nói & Viết là gì.
- **Nhận xét đáng tin hơn:** trợ lý AI chấm bài phải trích đúng chữ bạn đã nói hoặc viết, trích sai thì Nhịp trả lại để sửa. Đề Speaking từ video được so đúng với chữ của đề.
- **Bài luyện vài câu không còn bị quy ra điểm 0–200** và không đè lên điểm của đề đủ câu gần nhất.
- **Ngày làm bài Nói & Viết được tính vào chuỗi ngày**, ô Tuần này và số ngày có học. Mở phiên mà chưa làm câu nào thì không tính.
- Chấm bằng Claude Code báo rõ khi hết giờ, hết lượt hay công cụ chấm không chạy. Chấm phát âm không bỏ cả câu khi một bước phụ bị hỏng.
- Sửa lỗi: tiếng bíp không còn làm kẹt phòng luyện khi trình duyệt tạm dừng âm thanh; lưu tự đánh giá hỏng thì báo lỗi thay vì hiện dấu tích; sửa chỗ bắt đầu câu trong lúc đang lưu không còn bị báo nhầm là đã lưu.

### Nói & Viết: sửa sau khi thử trên máy thật
Thử từng trang với video và bài làm thật trên Windows, rồi sửa những chỗ làm mất bài, lệch câu hoặc báo sai.

- **Không mất phần đang làm:**
  - Nhịp bị tắt giữa bài Speaking thì mở lại là bản ghi tự tải lên; phiên còn mở thì làm tiếp từ câu bị dừng.
  - Bài bị ngắt giữa chừng vẫn chấm được những câu đã nói, bằng nút **Nộp phần đã nói**.
  - Phần tự rà đang gõ ở trang xem lại, bản đánh dấu video và đề Writing đang sửa dở không còn bị xoá khi trang tự cập nhật.
  - Xoá đề khỏi thư viện thì bài Nói đã làm vẫn còn tranh và tài liệu.
- **Tự đánh dấu video đúng hơn:** câu 8 chỉ đếm giờ đọc khi tài liệu đã hiện; câu 5–10 chuẩn bị đúng một lần 3 giây. Máy chưa chắc thì không lưu, và nói rõ nên xem lại câu nào trước.
- **Tách chữ và ảnh không đè lên phần bạn tự sửa;** tách hỏng thì thẻ đề nói lý do và cách thử lại. Thêm hai video liền nhau thì video sau xếp hàng chờ tới lượt.
- **Phòng Speaking:**
  - Kiểm tra micro báo ngay khi giọng nghe còn nhỏ.
  - Đề đứng yên khi hết giờ; đồng hồ và micro luôn nhìn thấy khi cuộn; không còn hai đồng hồ chồng nhau trên video.
  - "Làm lại câu này" không huỷ nhầm câu sau; tắt tiếng ở câu trước không làm câu sau mất tiếng.
- **Phòng Writing:** hết giờ thì báo và khoá ô gõ; dán, hoàn tác và vị trí con trỏ đúng như ô viết thường.
- **Trang xem lại:** đề video xem lại được đoạn đề; lời trích trong nhận xét được tô đúng chỗ; trả lời mẫu và bản ghi của bạn không phát chồng tiếng.
- **Thư viện đề:** dòng **Đã xoá N đề** để khôi phục trong 7 ngày, trên mọi trình duyệt. Tên đề giữ đủ dấu. Dán link YouTube thiếu `https://` vẫn nhận. Video chép dở được cảnh báo.
- **Thẻ Cấu trúc chuẩn TOEIC** ghi đúng điểm tối đa từng câu Speaking.

### Ghi chép, chép chính tả và màn đầu
- **Đọc theo từng câu:** chấm xong một câu chép chính tả là nói theo và nghe lại giọng mình được ngay, không phải chép hết bài.
- **Màn chào trên điện thoại gọn hơn;** "Nếu–Thì" ở trang chủ và Cài đặt thành "lời hẹn", "Điểm đầu vào" thành "Điểm lúc bắt đầu".
- **Ghi chép không mất chữ:** bôi đen rồi bấm H2, Danh sách, Checklist, Đậm… thì chữ giữ nguyên, và Ctrl Z lùi đúng một bước. Sơ đồ có thêm nút Làm lại; Hoàn tác không còn đưa sơ đồ về mẫu.
- **Bài chép từ Part 3, 4** dùng đúng băng của đoạn hội thoại, mỗi đoạn một dòng, gom theo đề và Part. Giờ, năm, số tiền viết bằng chữ hay chữ số đều được tính đúng.
- **Ôn tập:** nút chấm thẻ luôn nhìn thấy, kể cả thẻ có hình.
- Trang Ghi chép và Chép chính tả lúc còn trống chỉ hiện những nút cần để bắt đầu. Ô Chủ đề và Thẻ có nhãn nhìn thấy.
- Chữ nhỏ nhất trong ứng dụng là 12 px. Thông báo lỗi hoặc thông báo hiện lâu có nút đóng.

### Giao diện
- **Phông Be Vietnam Pro đi kèm trong app**, dùng cho mọi trang và phòng thi, không cần mạng. Chữ đậm nay hiện đậm thật trên Windows. Phiên âm dùng một phông riêng để đủ ký hiệu.
- **Mở hai cửa sổ cùng lúc:** sửa cùng một từ hay một bài tập thì Nhịp gộp lại; hai bên đổi cùng một ô thì hỏi giữ bản nào. Phần sửa lúc Nhịp đang tắt không còn mất khi đóng cả hai cửa sổ.
- **Chép chính tả với video YouTube:** hết báo nhầm "Trình phát YouTube chưa sẵn sàng sau 10 giây" trong khi video vẫn chạy được. Mạng đứt giữa bài thì Nhịp nói rõ, có mạng lại tự tải và phát lại câu đang nghe.
- **Chép chính tả dừng đúng cuối câu:** bấm phát ngay trên khung video, bằng phím phát hay tai nghe thì video cũng chỉ chạy trong câu đang chép rồi tự dừng. Đang dừng giữa câu thì nghe tiếp chỗ đó, hết câu thì nghe lại từ đầu câu.
- **Chuyển trang không còn chờ hiệu ứng:** máy vẽ hình chậm thì sau 1/4 giây trang mới hiện luôn, thay vì trang cũ đứng im.
- **Lật thẻ ôn, chữ đứng yên:** đáp án mọc xuống phía dưới, từ không nhảy chỗ. Giữ phím hoặc bấm dội Space, Enter sau khi lật không chấm nhầm thẻ; chấm bằng phím số hoặc bấm nút. Màn laptop thấp thì thẻ gọn lại, thanh chấm che đáp án ít hơn.
- **Mở trang là ở đúng chỗ ngay,** không cuộn trượt từ trên xuống; chỉ mục lục trong cùng trang mới trượt nhẹ. Trong phòng thi và phòng luyện, thông báo cũng không chuyển động.
- **Đánh dấu video Speaking:** khung video và nút tua luôn ở trong tầm mắt khi bạn cuộn tới danh sách câu.
- **Luyện câu ở Nói & Viết** bắt đầu với chưa chọn câu nào, không phải bỏ chọn cả đề. Đề sẵn sàng xếp trước đề nháp; sang câu mới thì trang về đầu; thanh trên của phòng Writing gọn lại một nửa ở cửa sổ hẹp.
- **Cửa sổ nửa màn hình:** bảng bài tập và bảng điểm xếp thành thẻ, không cắt mất cột nút. Đồng hồ làm bài không rung chữ số.
- **Nhịp học có tóm tắt cạnh bản đồ:** số ngày đã học, chuỗi dài nhất (từ ngày nào tới ngày nào) và ngày học nhiều nhất, ở trang Hôm nay và Tiến độ. Trên điện thoại, tên tháng cuối không còn bị cắt ("Th12" thành "Th1").
- **Chữ rõ hơn:** ngày giờ một kiểu 26/12/2026 14:05 ở mọi trang; "~5 phút" thành "khoảng 5 phút"; hôm chỉ có từ mới thì ghi "Học 12 từ mới". Sổ lỗi sai còn trống nói đúng là chưa có lỗi nào.
- **Cài đặt:** chữ gõ dở ở một mục không mất khi lưu mục khác. Xuất sao lưu giữ đủ mọi lượt ôn. Tệp sao lưu có phần cài đặt sai không làm hỏng trang nữa.
- **Hỏi trước khi mất dữ liệu:** xoá nháp bài Viết, bỏ ảnh của bạn ở thẻ từ và xoá tự đánh giá nay hỏi lại, nút xoá màu đỏ. Bỏ lời giải hay lời thoại bạn đã sửa, xoá liên kết của buổi học thì có nút **Hoàn tác**.
- Rời bài đã tự lưu không còn hiện nút đỏ như thể sắp mất bài. Nút "Huỷ lần thi này" đổi thành **Bỏ lần thi này**, hộp hỏi có hai nút khác chữ nhau. Xoá tệp đính kèm, khôi phục sao lưu nói rõ mất gì, giữ lại gì.
- **Chuyển cảnh êm hơn:** hộp hỏi và ảnh phóng to mờ dần khi đóng; trang Hôm nay không còn nháy hai lần. Phòng thi và phòng luyện vẫn đứng yên.
- **Nút và chữ:** nút giọng Mỹ, Anh to bằng các nút bên cạnh; lời giải ngay sau khi chấm, câu phân biệt Thi thật với Luyện, ghi chú và cụm từ trên thẻ từ to hơn.

### Trợ lý AI đáng tin hơn
- **Cô gửi đáp án sau thì trợ lý viết được lời giải** cho đúng các câu vừa có đáp án, cả khi chỉ dùng MCP (công cụ mới `nhip_set_explain`; `nhip_get_session` báo câu nào còn thiếu). Lời giải đã có được giữ nguyên; câu chưa có đáp án thì không viết trước. Bộ đo có thêm kịch bản S17 cho việc này.
- **Tự bắt đáp án chép sai:** mỗi lần trợ lý sửa buổi học, đáp án ghi là lấy từ tài liệu được so ngay với khoá trong tệp gốc. Khác khoá thì báo lỗi; không so được thì nói rõ là chưa so.
- **Qua MCP** (Claude Desktop…): trợ lý được nhắc viết lời giải ngay khi lưu bài, và thẻ từ mới có ví dụ làm lộ đáp án bài tập thì tự bỏ ví dụ đó.
- **Thêm bài nhanh hơn:** chỉ thêm nội dung thì trợ lý chạy kiểm nội dung và đối chiếu tệp gốc, không chạy cả bộ kiểm thử của ứng dụng.
- **Bộ đo (eval):** S7 kiểm được việc hỏi lại; tách "bị chặn quyền" với "làm sai"; thêm kịch bản S16 cho đường MCP.

### Kiểm thử và phát hành
- **Sửa lỗi cập nhật và gỡ trên Windows:** Nhịp đang chạy từ đường dẫn tên ngắn của Windows (dạng `NGUYEN~1`) nay được nhận ra và tắt trước khi chép hoặc xoá tệp. Lỗi có từ trước, bài kiểm Windows mới bật trên GitHub tìm ra.
- GitHub nay tự mở Nhịp trên trình duyệt thật (Ubuntu) và chạy các bài kiểm riêng của Windows cho mỗi thay đổi.
- Bản phát hành chờ bài kiểm cài đặt trên macOS đạt ở đúng nội dung được gắn tag; khi GitHub không cấp được máy Mac thì có cách phát hành có chủ đích (`docs/kiem-thu-cai-dat.md`).

## [2.9.0] — 2026-12-25

Bản này sửa 43 lỗi tìm được khi thử Nhịp với vai một người học mới, và cho sửa mindmap ngay trên sơ đồ.

### Cần biết khi cập nhật
- **Chép chính tả: từ gõ thừa nay trừ điểm** như từ sai (trước đây gõ thừa bao nhiêu vẫn 100%). Lần làm cũ giữ nguyên điểm.
- **Gói đề `.zip` nay mang cả PDF mà đề dùng làm đề in**; tài liệu đính kèm buổi mà đề không dùng thì bỏ ra và nói tên. Nhịp 2.8.0 trở về trước không nhập được gói có PDF.
- **Gói tải về gọn hơn:** không còn kèm bài kiểm thử, eval và tài liệu nội bộ. Cập nhật từ bản cũ thì các tệp này được dọn khỏi thư mục cài; dữ liệu học không bị đụng tới. `npm run check` trong bản cài chỉ kiểm nội dung bài học.

### Cài đặt
- **Không còn mở hai bản Nhịp cùng lúc:** khi Nhịp đang chạy nhưng bị đứng, bấm mở lần nữa sẽ đợi tới 20 giây. Vẫn đứng thì Nhịp báo bạn, thay vì mở bản thứ hai trên cùng dữ liệu học.
- **Cập nhật an toàn hơn trên máy chậm:** trước khi cập nhật hoặc gỡ, trình cài đợi Nhịp trả lời tới 20 giây (trước là 1,2 giây) rồi mới kết luận Nhịp không chạy. Nhịp vẫn mở mà không trả lời thì trình cài báo bạn đóng Nhịp, thay vì tắt cứng.

### Tên gọi
- **Tên dễ hiểu hơn:** các chữ "ROI", "FSRS", "Cornell", "Studio" trên màn hình và trong hướng dẫn được thay bằng tiếng Việt: "Gợi ý hôm nay", "Lịch ôn", "Từ đang học", "Ghi chú buổi học", "Sửa sơ đồ". Mục chọn thuật toán trong Cài đặt và trang Phương pháp học giữ tên gốc. Dữ liệu và cách tính không đổi.

### Sửa mindmap ngay trên sơ đồ
- Trong cửa sổ Sửa sơ đồ, mindmap **bấm, bấm đúp và kéo thả được trực tiếp** (`js/features/shared/mindmap-canvas.js`, `js/domain/mindmap-edit.js`): thêm ý con, thêm ngang hàng, sửa chữ trên ô, đổi thứ tự, chuyển cả nhánh, xoá, hoàn tác; có phím tắt và chạm giữ trên điện thoại. Không giới hạn số tầng. Mã và form Nhánh nhanh tự đổi theo.
- Chữ có ngoặc trong ô, vd. "noun (danh từ)", không còn bị cắt mất phần ngoài ngoặc khi dùng Nhánh nhanh.
- Đóng cửa sổ Sửa sơ đồ (Esc, bấm ra ngoài, nút Đóng) khi đã sửa mà chưa lưu thì hỏi trước.

### Ghi chép và từ vựng
- **Ghi chép không mất chữ:** đang viết dở mà tải lại hoặc đóng cửa sổ thì trình duyệt hỏi trước; hai cửa sổ cùng sửa một ghi chép thì bản lưu sau thành ghi chép riêng thay vì đè lên bản trước; ghi chép đã bị xoá ở cửa sổ khác thì chữ đang viết được lưu thành ghi chép mới.
- **Buổi học mới không bị thêm hai lần** khi đang mở hai cửa sổ: buổi, từ, bài tập, bài chép từ nội dung lớp có id cố định theo nội dung.
- Không còn báo nhầm "Có N thay đổi chưa lưu" khi tải lại trang ngay sau khi sửa.
- Ở chế độ Đọc, nhấp đúp một từ thì chọn từ đó (tạo thẻ, tra từ), không còn nhảy sang Viết; cả ở tab Bài học của buổi học. Nút "Lưu chữ đang chọn thành thẻ" dùng được khi đang đọc.
- Lọc theo Part ra đúng ghi chép của buổi đã chọn Part đó.
- Sơ đồ Flowchart sai mã thì nói dòng nào sai, không còn báo "Hợp lệ".
- Sơ đồ tự gõ lấy tiêu đề theo nội dung, không mang tiêu đề của mẫu.
- Câu đề còn chỗ trống ("(131) ___") không bị lấy làm ví dụ của thẻ từ.
- Bấm nút xong, con trỏ bàn phím ở lại chỗ đang làm thay vì về đầu trang (`js/core/focus-keep.js`); khung nhích mốc của Chép chính tả không tự đóng.

### Chép chính tả và đọc theo
- **Đọc theo (shadowing) ghi âm được trở lại:** trước đây bấm Ghi âm là tự dừng ngay, bản ghi rỗng. Bấm ghi câu khác khi câu trước chưa dừng thì câu trước được giữ.
- **Chép chính tả có mục riêng trong nhóm Luyện**; `Ctrl K` tìm được bằng "shadowing", "đọc theo", "nói theo"; lệnh cũ đổi tên thành "Chép tiếp bài đang dở". Trên điện thoại thanh trang của nhóm tự cuộn tới trang đang mở.
- Phụ đề bị lưu sai mã chữ ("Iâ€™m") được sửa lại ("I’m") và báo số chỗ đã sửa; bảng xem trước theo mốc đã chỉnh lệch.
- Tách lời tự động không cắt đôi "3:30 p.m."; ở bước xem trước có **Gộp với câu sau**, **Bỏ câu**, **Hoàn tác**.
- Lần đầu dùng, Nhịp nói trước là phải tải mô hình nghe (khoảng 484 MB) và báo tiến độ; mất mạng thì nói là mất mạng, kể cả khi dán địa chỉ YouTube.
- **Ô chọn chất lượng Whisper khi tách phụ đề** trước đây không có tác dụng, nay chạy đúng mức đã chọn.
- Ghi vào sổ lỗi sai lần hai thì báo là đã có. Khoá đáp án sai một dòng chỉ báo một lần.
- Lời báo ảnh hỏng và lỗi mic nói rõ nguyên nhân và cách xử lý.

### Nghe và đọc
- Máy trống có nút **Thử đề mẫu** (15 câu Reading tự soạn, 12 phút).
- **Xuất gói** tải thẳng tệp `.zip` (`POST /api/exam-pack/export`), không phải gõ lệnh.
- Phòng thi bằng bàn phím: mỗi câu một điểm dừng `Tab`, mũi tên đi giữa A–D, trình đọc màn hình đọc đáp án vừa chọn.
- Menu **Luyện theo Part** không còn bị chân trang che; số phút ở menu khớp với phòng thi.
- Đóng hộp "Nộp bài?" thì con trỏ về nút Finish test.

### Nói và Viết
- Nhịp bị tắt giữa bài Nói: mở lại thì các câu đang chờ **tự tải lên và nộp**, không phải bấm.
- Nháp Viết nói rõ câu nào, bao nhiêu từ, có nút làm tiếp đúng câu đó và **đồng hồ chạy tiếp** từ lúc dừng (bỏ tick được).
- **Lời chép không còn từ bịa:** khi bản ghi bắt đầu giữa câu, Whisper hay thêm cả câu người học không nói (11–20 từ, làm tốc độ nói sai). Nhịp phát hiện và nghe lại không kèm câu mồi; từ nào vẫn không có tiếng tương ứng thì gạch ngang và không tính.
- Bản ghi rất ồn có cờ "Nhiều tiếng ồn" kể cả khi không có khoảng lặng, kèm lời dặn; không còn nhận xét "giọng đều đều" hay "nói quá giờ" từ tiếng ồn.
- Máy không có giọng đọc tiếng Anh: hiện chữ của hướng dẫn và câu hỏi đủ lâu để tự đọc (trước đây câu 8–10 trôi qua mà không ai thấy câu hỏi).
- Mất mic giữa lúc nói: thanh trên cùng ghi "Đã dừng ghi", không kẹt ở "Đang ghi âm".
- Hai phòng luyện không còn tràn ngang khi cửa sổ hẹp.
- Thi thật ở phòng Viết không còn chặn `Ctrl A`.
- Lời chỉ cài bộ máy theo đúng Windows hoặc macOS; mic bị chặn thì chỉ cách làm được trong cửa sổ Nhịp; tải giọng đọc bị đứt mạng thì nói rõ, không còn "sai SHA-256" hay `urlopen error`.
- Trang xem lại không còn hiện đường dẫn tệp trên máy; lời báo về Claude Code chỉ một việc cần làm và chỉ sang khung tự rà không cần AI.

## [2.8.0] — 2026-12-24

Người mới có bài để làm ngay, và AI giúp đưa tài liệu của bạn vào Nhịp hoặc tìm đề khi chưa có. Hai nút AI cần Claude Code và gói Claude của bạn; phần còn lại dùng được không cần AI. Bản này cũng gộp hai chặng v8 làm trên nhánh `main` (14–15/12).

### Người mới bắt đầu
- **Phiên học đầu khoảng 5 phút** (`#/bat-dau`): ba câu hỏi ngắn bỏ qua được, làm thử 8 câu Part 5 có giải thích, học 5 từ trong bài rồi chọn bước tiếp theo. Dùng cho cả người tự học lẫn người học lớp, không cần mạng hay AI. Thoát giữa chừng thì lần sau làm tiếp; người đang dùng Nhịp không bị hiện lại.

### Trợ lý AI
- **Nút "Nhờ AI tìm đề"** cho người chưa có tài liệu: chọn phần muốn luyện và mức điểm, AI tìm trên web và gợi ý tối đa 8 đề có nhãn Chính thức, Miễn phí hoặc Chưa rõ nguồn. Nhịp bỏ liên kết không có trong kết quả tìm kiếm và bản chép của sách đang bán; không tự tải đề.
- **Nút "Nhờ AI soạn bài"** ở trang Gửi tài liệu: Nhịp gọi Claude Code trên máy bạn (gói Claude của bạn) đọc tệp Word, PDF (cả bản scan), Excel, PowerPoint, văn bản, ảnh chụp đề rồi thêm bài học, từ vựng, bài tập vào đúng buổi. Có tiến độ, nút Dừng, báo cáo và đối chiếu với tệp gốc. Hỏi đồng ý trước khi gửi; AI chỉ đọc được tệp bạn chọn, không chạy lệnh, không ghi đè đáp án.
- Claude Code thêm bài không còn dừng giữa chừng vì công cụ MCP bị chặn quyền: trong thư mục Nhịp, MCP `nhip` chỉ để xem, việc ghi làm bằng lệnh. Claude Desktop, Codex, Cursor, VS Code và máy không cài Node.js vẫn có đủ công cụ.

### Điểm và phiên bản
- Điểm thi thử ở trang chủ, danh sách bài và trang Tiến độ ghi rõ là **ước tính**; điểm đầu vào bạn tự nhập thì không.
- Hiện **số phiên bản** ở chân trang và cuối trang Cài đặt, kèm nút sao chép để gửi khi báo lỗi.

### Từ điển Hình ảnh
- **Một viền mảnh** ôm cả từ lẫn nghĩa của từ đang chọn (thay viền kép dày); không còn đè lên từ hay nghĩa bên cạnh.
- **Đường nối vuông góc** từ ô từ tới đúng hình, không bao giờ cắt chữ, nghĩa hay con số; hình của từ khác (đang tối) thì né khi vòng gần. Gói sách 4800 mới có thêm `target` (đúng vật của từ trong tranh lớn); bản Nhịp cũ bỏ qua trường này.
- Sửa cỡ chữ nghĩa bị tính sai khi máy bật "giảm chuyển động" (nghĩa và viền lấn sang từ bên cạnh).
- Trang sách viết **nghĩa gọn** (`viGon`, gói 4800 mới) cho vừa ô; danh sách từ, thẻ học và tìm kiếm vẫn giữ nghĩa đầy đủ.
- Nghĩa Việt dài không nới đè sang từ bên cạnh hay lên chính từ của nó; dòng tổng quan không còn làm trang tràn ngang trên điện thoại.

### Từ vựng
- **Gỡ bộ 400 từ có sẵn** (10 Stage chọn theo sách *4800 Visual TOEIC Words*): Nhịp không phát hành danh sách từ kèm nghĩa theo sách. Từ bạn đã nhập vào sổ và lịch ôn được giữ nguyên. Vẫn nhập được CSV/Anki và bộ từ theo sách của chính bạn.

### Phát âm từ vựng
- Nút chọn giọng **US / UK** trực tiếp trên thẻ ôn, bảng từ, khối từ điển và Từ điển Hình ảnh; nút "Nghe chậm" có thêm mức `0,75×` và `0,85×`.
- Nút "Nghe chậm" mặc định **0,9×** (trước là 0,8×); đổi trong Cài đặt → Phát âm (0,6× đến 0,9×). Mức đã tự chọn được giữ.
- **Tập phát âm từ offline** (`js/features/shared/word-pronounce.js`, `POST /api/pronunciation/check-word`): ghi âm một từ, bộ máy trên máy chỉ ra âm chưa đúng.
- Giọng Kokoro đọc đúng số thứ tự từ 21 trở lên (`21st`) và đánh vần chữ viết tắt (`KPI`, `HR`); âm đã lưu của bản cũ được tạo lại.
- "Gặp lại trong đề" chỉ lấy câu của bài đã làm xong, đọc cả đề bài và đoạn văn.

### Bảo mật và chống mất dữ liệu
- Tệp `.ttml`, `.dfxp` và mọi `+xml` trong `tai-lieu/` mở trong sandbox; gói zip khai cỡ sai, quá lớn hoặc trùng tên bị từ chối; MCP `nhip` chặn liên kết trỏ ra ngoài dự án; bộ máy chặn mã phiên kiểu `D:tên` và giới hạn mọi thân JSON ở 1 MB.
- Khôi phục sao lưu và xoá dữ liệu xếp hàng sau các thao tác đang gửi, báo lỗi thay vì im lặng; nháp ở trang đánh mốc, sửa đề Writing và hai phòng luyện không bị vẽ đè khi dữ liệu đổi; tách đề vẫn chạy khi rời trang.
- Sao lưu lên thư mục đồng bộ gồm cả người chỉ dùng Nói & Viết; đổi tên tệp nguyên tử có thử lại khi Windows đang khoá tệp.
- Bộ máy: chấm bằng Claude API, Claude Code và xoá bài không chạy chồng nhau; hai tiến trình mở CSDL mới cùng lúc không còn lỗi `database is locked`.

### Cấu trúc
- `web/api.py` tách thành các router trong `web/routes/`; gộp hàm zip, đổi tên tệp; AGENTS.md, skill và vai trò agent gọn lại.

## [2.7.2] — 2026-12-22

Ra mắt **Studio Sơ đồ Mermaid 2 cột (Mẫu 2)** kèm thẻ **Framed Studio Block** trong Ghi chép & Cornell buổi học; hoàn tất **QA/QC 6 Persona** vá toàn bộ lỗi bảo mật ReDoS, race condition, hiển thị mobile `320px/375px`, A11y/bàn phím và Chép chính tả/Speaking.

### Studio Sơ đồ Mermaid 2 cột (Mẫu 2) & Framed Studio Block
- **Modal Studio 2 cột (`js/features/shared/mermaid-studio.js`, `index.html`, `huong-dan.html`):** dùng native `<dialog closedby="any">` + `showModal()` (fallback `pointerdown`/`pointerup` có reset `pointercancel`, tự đóng khi chuyển route). Cột trái hỗ trợ đặt tiêu đề (lưu bằng comment `%% title:` không đổi `SCHEMA = 4`), nhập tệp `.mmd`/`.txt`/`.md` (tự tách nhiều khối, chặn tệp nhị phân có null byte và `> 256 KB`), chuyển **Mã Mermaid / Nhánh nhanh** (giữ nguyên độ sâu `mindmap` ≥ 3 tầng & hình tròn `circle`), 3 mẫu TOEIC 1 chạm. Cột phải xem trước SVG sống, đổi hướng `TD ↔ LR`, zoom kích thước thực `55%–180%`, phím tắt `Ctrl+Enter`.
- **Thẻ Framed Studio Block & Lightbox (`js/core/markdown.js`, `js/features/notes.js`, `js/features/session/notes.js`, `css/pages.css`):** khung `.md-mermaid` có badge loại sơ đồ, tiêu đề, nền chấm bi, nút **Phóng to** (`60%–200%`), **Sao chép**, và **Mở Studio sửa** / **Xoá** (chế độ `mermaidEdit: true`), giữ nguyên `<details class="md-mermaid__src">`. Tích hợp ở cả trang `#/notes` lẫn tab Ghi chú Cornell buổi học (`?tab=notes` & `?preview=1`).

### Tăng tốc, Bảo mật, Race condition & A11y sau QA 6 Persona
- **Lõi `mermaid-lite.js` tuyến tính $O(n)$:** thay `DANGEROUS_RE` (200k khoảng trắng: `10,950 ms → 4.73 ms`) và `EDGE_PAT` (80k khoảng trắng: `1,852 ms → 1.95 ms`) bằng bộ quét tuyến tính; xoá trọn thẻ XSS lồng nhau; hỗ trợ nút stadium `A([...])`, cạnh nối chuỗi `A --> B --> C`, nhãn chứa `|` và back-edge chu trình (DFS trước BFS); sinh `marker id` duy nhất & chiều cao Timeline động.
- **Chống race & toàn vẹn trạng thái (`mermaid-studio.js`, `ui.js`, `notes.js`):** khoá cờ `committing`/`isClosed` (chống triple-click / triple `Ctrl+Enter` chèn trùng), khoá `deleting` (chống double-click `Xoá` mất khối kế), đóng modal cũ trước khi mở mới, sinh ID nút `S<k>` nhỏ nhất chưa dùng (hết self-loop `S3 --> S3`), chặn chuyển `Nhánh nhanh` khi mã không nhận diện được; `TA.ui.panel` tự đóng khi đổi route khác `path0`; cập nhật đếm từ FSRS khi sửa/xoá sơ đồ ở chế độ Đọc (`!dirty`) và làm dịu nút `Lưu` khi `!dirty`.
- **Mobile `320px/375px` & Bàn phím/A11y (`css/pages.css`, `css/components.css`, `session/notes.js`):** sơ đồ rộng giữ `scale=1` cuộn ngang mượt trong `.md-mermaid__stage`; Lightbox `200%` & Studio `180%` cuộn trọn mép trái; Cornell mobile (`≤ 720px`) tự giãn theo nội dung thay vì kẹp `224px`; thu gọn header/footer Studio trên `320px` (`43% → 28%`). `Esc` đóng popover giấy/Part; trả focus sau sửa/xoá sơ đồ cuối; vòng focus 3 nút Zoom đủ 4 cạnh (`outline-offset: -2px`); vòng focus cho nút `Ảnh`; nút xoá `Nhánh nhanh` giữ `32×32px` và đủ `aria-label`.

### Chép chính tả, Speaking & Kiểm thử
- **Chép chính tả (`js/domain/dictation-engine.js`, `dictation-new.js`, `dictation-youtube.js`):** chấp nhận `Ph.D.`/`PhD`, `U.S.`/`US`, `M.S.`, `B.A.`, `M.A.`, `U.K.`, `D.C.` và giờ dính `3:30p.m.`/`3:30 pm` (`100%`) mà vẫn tách đúng từ thường dính dấu chấm; gọi `disableCaptions()` trong `playAll()`; tự thu gọn fallback sau cài `yt-dlp` và xoá nhãn `extractSource` khi đổi sang dán/tải tệp thủ công.
- **Speaking video ngắn (`js/features/sw-speaking-practice.js`, `css/sw.css`):** nút tắt tiếng phản ánh đúng trạng thái hiệu lực (`autoMuted || userMuted` → `Đang tắt tiếng`, `aria-pressed="true"`); giữ nhãn `PREPARATION TIME` gọn 1 dòng.
- **Kiểm thử:** thêm `tools/tests/mermaid-studio.test.mjs`, cập nhật selector trong `tools/features-e2e.py`, sửa mock `ctx.cleanup` ở `tools/tests/notes-o1b.test.mjs`, bổ sung test hồi quy ở `dictation-punct-yt-cc.test.mjs` và `sw-speaking-video-fixes.test.mjs`.

## [2.7.1] — 2026-12-22

Nâng cấp lớn trang **Ghi chép** kiểu Notion kèm căn chuẩn dòng kẻ giấy vở/Cornell & đồng bộ phông chữ toàn dự án; chấm **Chép chính tả theo từ** (không bắt gõ dấu câu) kèm tự tắt CC YouTube & chiến lược xử lý 4 trường hợp phụ đề; tối ưu bộ máy **Whisper offline** chính xác cao và vá lỗi sau QA đa Persona.

### Ghi chép kiểu Notion, Giấy vở/Cornell chuẩn & Đồng bộ phông chữ
- **Mục Ghi chép & Trang Ghi chép (`js/domain/notes.js`, `js/features/notes.js`, `js/core/markdown.js`):** đổi nhãn điều hướng `Kho` → **Ghi chép** (giữ `SCHEMA = 4`). Màn 1 (**Mục Ghi chép**) gộp cả ghi chú Cornell buổi học theo nhóm ngày, lọc **Part · Chủ đề · Phân loại · Tìm kiếm không dấu · Sắp xếp**. Màn 2 (**Trang Ghi chép**) mặc định mở chế độ **Đọc** với checklist bấm được tự lưu vào SQLite (giữ nguyên code fence thụt `0–3` dấu cách), chế độ **Sửa** viết liền mạch trên mặt giấy không còn hộp trắng khi focus, tiêu đề `<textarea>` tự co giãn cả khi resize cửa sổ, giữ guard `keepDom: true`.
- **Tab Ghi chú buổi học (`js/features/session/notes.js`, `css/pages.css`):** thêm nút **Xem trước** Markdown (hỗ trợ ảnh `nhip-file://` & Mermaid); vạch Cornell bằng `border` CSS Grid thật (gập sạch 1 cột ở `≤ 720px`); **đồng bộ chiều cao hai chiều** giữa `#f-cues` và `#f-main` trên desktop (`≥ 721px`, bội `28px`, tối thiểu `224px`, kéo giãn hay thu nhỏ đều khớp `0px` lệch).
- **Chân chữ nằm đúng trên dòng kẻ / hàng chấm bi (`css/pages.css`):** gỡ gradient khỏi `.note-page`; đặt đường kẻ `1px` ngay dưới baseline chữ (`32px` ở Ghi chép, `28px` ở Cornell buổi học) và lưới chấm bi khớp nhịp `32px` bằng `background-origin: content-box` + `background-attachment: local` ở cả Viết và Đọc (không cắt ngang Mermaid/ảnh). Bỏ icon lịch trùng lặp, thêm `tabular-nums` và `transform-origin` chuẩn cho popover.
- **Đồng bộ phông chữ toàn dự án (`css/tokens.css`, `css/base.css`, `js/domain/mermaid-lite.js`):** hợp nhất `--font-sans` và `--font-serif` về hệ sans-serif `Be Vietnam Pro` + fallback hệ thống (loại bỏ `Cambria`/`Times New Roman`, giữ `--font-mono` cho mã/IPA/timestamp), thêm `font-synthesis-weight: none;` và `font-family="var(--font-sans)"` trong SVG Mermaid.

### Chép chính tả theo từ, tự tắt CC YouTube & 4 trường hợp phụ đề
- **Chấm theo từ (`js/domain/dictation-engine.js`, `js/features/dictation.js`):** người học không cần gõ dấu phẩy, chấm, hỏi, chấm than, chấm phẩy, hai chấm, ngoặc kép, gạch ngang dài (`—`, `–`) hay viết hoa; tách dấu câu dính giữa chữ cái mà giữ nguyên số/giờ/tiền/phần trăm/viết tắt; tha bỏ dấu nháy đơn cho 30 dạng rút gọn không mơ hồ (vẫn bắt lỗi từ mơ hồ như `its`, `well`, `ill`, `were`, `hell`, `shed`, `shell`, `wed`, `id`). Dấu câu hiển thị trung tính ngoài `.dw--wrong`/`.dw--typo` kèm dòng hướng dẫn rõ ràng.
- **Tự tắt CC YouTube (`js/features/dictation-youtube.js`):** thêm `cc_load_policy=0&iv_load_policy=3` vào `embedUrl` và gửi `unloadModule`/`setOption` (`captions`/`cc`) qua `postMessage` khi `ready`, `onApiChange`, `play` và `onStateChange` (`1`/`5`).
- **Xử lý 4 trường hợp phụ đề (`js/domain/subtitles.js`, `js/features/dictation-new.js`):** gắn nhãn **Phụ đề gốc (thủ công)** vs cảnh báo **Phụ đề tự động** kèm đếm `lowconf` và nút 1 chạm chuyển sang bản gốc (`data-yt-use-manual`); bổ sung cờ `eEst`/`hasEnd` để ngắt câu theo khoảng nghỉ giữa 2 từ ngay trong cùng cue `json3`/`srv3`; thêm nút **"Phụ đề nhúng chưa chuẩn? Tách lại bằng Whisper"** (`mode="whisper"`). Tài liệu nghiên cứu chi tiết tại `docs/nghien-cuu-phu-de-whisper.md`.

### Whisper offline chính xác cao & Bảo mật
- **Tách riêng `AsrEngine.transcribe_dictation()` (`engine/src/toeic_grader/pipeline/asr.py`):** giữ nguyên `transcribe()` cho Speaking; bổ sung `vad_filter=True`, `condition_on_previous_text=True`, `DICTATION_INITIAL_PROMPT` sạch, 3 mức chất lượng **`fast` / `standard` / `accurate`** chọn ngay ở `#/dictation/new` (`FormData` `quality`, API trả HTTP `400` nếu sai).
- **Tiền xử lý & tách câu (`engine/src/toeic_grader/exams/subtitles.py`, `web/api.py`):** khử DC offset, lọc thông cao Butterworth 80 Hz (`sosfiltfilt`), chuẩn hoá RMS `-20 dBFS` (tính trong `float64`, trần `+24 dB`, limiter `≤ 0.95`, xử lý an toàn `NaN`/`Inf`/`(N, 0)`/`float64 1e100`), trần thời lượng 60 phút, lọc ảo giác (đã vá **P1 ReDoS** từ `4,05 s → 0,432 ms`), bổ sung viết tắt nhiều dấu chấm (`u.s.`, `u.s.a.`, `u.k.`, `ph.d.`, `m.s.`, `b.a.`, `m.a.`, `d.c.`), chặn ký tự điều khiển đầu/cuối URL trước `.strip()`, bỏ `inspect.signature` trong `api.py`.

### Kiểm thử & Tài liệu
- Thêm các bộ test `notes-notion-ui.test.mjs`, `dictation-punct-yt-cc.test.mjs`, `test_whisper_subtitles_accuracy.py`, cập nhật `dieu-huong-v8-5.test.mjs`, `dictation-youtube.test.mjs`, `dictation.test.mjs`, `notes-o1b.test.mjs`, `ux-audit-desktop.test.mjs`, `subtitles.test.mjs`, `dictation-autosub.test.mjs`, `test_dictation_subtitles.py`. Cập nhật `docs/agent/chep-chinh-ta.md`, `huong-dan.html`.

## [2.7.0] — 2026-12-21

Nâng cấp ba mảng lớn: tự lấy phụ đề Chép chính tả (YouTube & offline), sửa Speaking video ngắn/chống lọt tiếng, và làm mới trang Ghi chú thành cuốn vở thật kèm ảnh nhanh & sơ đồ Mermaid SVG offline.

### Chép chính tả tự lấy phụ đề
- **Tự lấy phụ đề YouTube (`POST /api/dictation/youtube-subtitles`, `#/dictation/new`):** khi mở qua `Nhip.cmd`, dán link YouTube sẽ tự lấy trọn bộ track tiếng Anh (`manual > auto`, ưu tiên `accent` Anh-Mỹ / Anh-Anh / tự động, định dạng `json3 → srv3 → vtt`), tự điền tiêu đề & thời lượng và phân tích câu ngay; bộ chọn track nhanh ở bước 2. Chỉ dùng `yt-dlp` với `skip_download=True`, không tải video/âm thanh, không đọc cookie; chỉ tải HTTPS từ allowlist timedtext của YouTube/Google (≤ 8 MB). Khi thiếu `yt-dlp` (HTTP 503), hiện nút cài 1 chạm gọi `POST /api/sw-youtube-setup`.
- **Tách phụ đề video/âm thanh cục bộ offline (`POST /api/dictation/extract-subtitles`):** tách phụ đề nhúng qua PyAV (`vtt`) trước, nếu không có thì fallback `faster-whisper` offline (`whisper-json` có mốc từng từ `words`). Kiểm sớm `Content-Length`, lọc đuôi tệp chống NTFS ADS và xoá tệp tạm trong `finally`.
- **Dự phòng thủ công:** khu vực dán/kéo thả phụ đề thu gọn trong `<details>`, vẫn dùng tốt ở `file://`.

### Speaking video ngắn & chống lọt tiếng
- **Tự đánh mốc thông minh (`auto_marks.py`, `auto_apply.py`):** `_gap_score()` chấp nhận cửa sổ trả lời ngắn hơn `resp_s` (xuống `max(5.0, 0.3 * resp_s)`) thay vì phạt cứng gây lệch dây chuyền; `suggest_marks()` giới hạn cửa sổ theo tiếng bíp câu kế tiếp + dò khoảng lặng cuối lời mẫu vào `sample_answer`; `trim_prompt_starts()` đảm bảo `play` không chồng lên `sample_answer`/`teacher_review`.
- **Phòng luyện Speaking (`sw-speaking-practice.js`):** thêm ô mặc định **Tắt tiếng video ở câu nhìn đề (Q1–4) & pha chuẩn bị** và nút bật/tắt tiếng video ngay trên thanh trên cùng (`sw-room__bar`); tự tắt tiếng trong pha `reading`, `prep`, `response` và Q1–4; đóng băng khung đề & đếm bù đủ thời gian chuẩn ETS khi video ngắn hơn giờ thi (cả luyện lẻ lẫn đủ 11 câu); sửa luyện lẻ Q9–10 không phát nhầm cuối câu trước; chặn phát lấn sang `sample_answer`/`teacher_review`. Giữ phòng thi tĩnh 100%.

### Cuốn vở, ảnh nhanh, Mermaid SVG offline & Sổ từ vựng
- **Sơ đồ Mermaid 100% offline (`js/domain/mermaid-lite.js`, 0 dependency):** render SVG an toàn (escape XML/HTML, chống XSS, dùng biến CSS đổi theo sáng/tối, tự wrap chuỗi dài) cho `mindmap`, `flowchart`/`graph` (`TD`/`TB`/`LR`/`RL`) và `timeline`.
- **Mở rộng Markdown (`js/core/markdown.js`) & Ảnh nhanh (`js/features/shared/media.js`):** hỗ trợ khối ```` ```mermaid ```` (kèm mã nguồn thu gọn), ảnh `![alt](nhip-file://<id>)`, checklist `- [ ]` / `- [x]`; nén ảnh ≤ 1280px WebP/JPEG (`putNoteImage`), hỗ trợ dán `Ctrl+V`, kéo thả, nút chèn ảnh và phóng to lightbox có kiểm tra an toàn scheme.
- **Giao diện cuốn vở (`#/notes`, `#/session/:id?tab=notes`):** gáy lò xo, 5 bookmark tab phân loại (*Tất cả · Ghi chú bài học · Nhật ký viết · Ghi chú từ vựng · Đã ghim*), 4 kiểu giấy (**Kẻ ngang · Chấm bi · Cornell · Trơn**, giữ `SCHEMA = 4`), thanh công cụ 1 hàng gọn (xuống hàng sạch ở `375 px`) kèm trình tạo nhanh Mind map, 3 chế độ Viết / Song song / Đọc, sửa dứt điểm vỡ hàng ô `date`/`tags`.
- **Sổ từ vựng (`views.js`, `forms.js`, `vocab.js`, `pages.css`):** bỏ `position: absolute` ở `.word__actions` và thêm `flex-wrap: wrap` ở `.word__top` để không đè hoặc ép gãy giữa từ; hiển thị `card.note`, cụm từ, họ từ, bẫy TOEIC và nối mượt sang **Ghi chú từ vựng** trong vở; cho dán ảnh nhanh ngay khi thêm từ mới.

### Kiểm thử & Tài liệu
- Thêm 5 bộ test mới (`dictation-autosub.test.mjs`, `sw-speaking-video-fixes.test.mjs`, `notebook-ui.test.mjs`, `test_dictation_subtitles.py`, `test_speaking_short_video_marks.py`) và cập nhật `AGENTS.md`, `docs/agent/chep-chinh-ta.md`, `docs/agent/noi-viet.md`, `huong-dan.html`.

## [2.6.2] — 2026-12-20

Bản sửa lỗi sau đợt rà soát QA toàn bộ giao diện (28 phát hiện, trọng tâm Nói & Viết và Nghe & Đọc): không còn mất bài làm dở, mất bản ghi nói hay mất đường khôi phục đề đã xoá; nhiều lỗi trước đây im lặng nay báo rõ.

### Sửa lỗi mất dữ liệu
- **Làm bài từng câu (quiz) không còn mất lượt làm dở khi tải lại hay đóng tab:** lượt dở được lưu vào bài sau mỗi thao tác; mở lại bài thấy lời nhắc **"Tiếp tục lượt dở"** (hoặc **"Bỏ lượt dở"** có xác nhận). Đồng bộ nội dung lớp cũng không dọn bài đang làm dở.
- **Xoá đề Nói & Viết nay hỏi xác nhận trước;** nút **"Đóng"** trên thông báo thùng rác chỉ ẩn thông báo trong phiên — đề vẫn khôi phục được trong 7 ngày (trước đây bấm Đóng là mất nút khôi phục).
- **Ghi Speaking không còn mất bản ghi khi tải lại trang giữa chừng:** mỗi câu ghi xong được lưu tạm trên máy trước khi tải lên; mở lại phòng luyện thấy banner khôi phục với nút **Tải lên lại** / **Xoá**.

### Sửa lỗi im lặng và trải nghiệm
- **Lỗi mạng không còn xoá mất khối chấm điểm tự động** hay làm điểm của bài đã làm biến mất im lặng: lỗi hiện ngay trong khối kèm hướng dẫn; danh sách bài đã làm báo bằng toast một lần.
- **Audio hỏng trong quiz và ôn xoáy lỗi sai** hiện cảnh báo rõ cạnh nút nghe thay vì im lặng.
- **Xem lại bài Speaking:** một endpoint lỗi thoáng qua không còn làm sập cả vùng tổng kết; trang tự thử lại.
- **Nháp Writing mở ở 2 tab:** tab đang soạn được cảnh báo khi tab kia vừa ghi nháp (trước đây ghi đè im lặng).
- **Tra từ Merriam-Webster khi offline** báo "không có kết nối mạng" thay vì mở cửa sổ chết.

### Giao diện và trợ năng
- **Trạng thái mic khi ghi Speaking** được trình đọc màn hình thông báo (Mic tắt / Đang thu âm / Mic sẵn sàng); hộp hỏi "làm lại câu này" giữ tiêu điểm bên trong và đóng được bằng **Esc**.
- **Danh sách câu trong quiz bấm nhảy tới câu được,** có nhãn trạng thái cho trình đọc màn hình; tab Nói & Viết hỗ trợ thêm phím **Home/End**.
- **Sổ lỗi sai ghi thời điểm đã sửa:** chip "Đã sửa" hiện ngày sửa khi rê chuột; làm sai lại thì bỏ mốc. Đây là dữ liệu nền cho thống kê tiến bộ ở các bản sau.

### Kiểm thử
- Bộ test case QA/QC **89 case** (`docs/kiem-thu-qa-qc.md`) kèm ma trận truy xuất từng lỗi → case; test tự động mới cho mốc thời điểm sửa lỗi.
- Kiểm thử cài đặt toàn bộ đạt (17/17 bước trình duyệt trên 53 trang) và UI smoke Playwright 546 kiểm tra × 15 viewport không lỗi.

## [2.6.1] — 2026-12-18

Sửa giọng nam đọc câm, tải đề Speaking từ YouTube, chọn tốc độ nghe chậm và xoá dữ liệu cho sạch hẳn.

### Sửa lỗi
- **Giọng nam Kokoro (Michael, George) không đọc:** model FP16 trả âm thanh câm (NaN) với nhiều câu khi ONNX Runtime tối ưu ở mức cao nhất. Bộ máy nay tối ưu ở mức EXTENDED, câu nào vẫn ra NaN thì đọc lại ở tốc độ lệch ±0,02 (không nghe ra khác); hỏng hẳn thì báo để ứng dụng dùng giọng trình duyệt thay vì phát im lặng. Bộ đệm âm thanh cũ (có thể chứa tệp câm) được bỏ.
- **Tải đề Speaking từ YouTube luôn lỗi ở chế độ "Nhanh (360p)":** YouTube không còn cấp tệp gộp sẵn hình và tiếng cho hầu hết video. Nay chỉ có hai mức **720p** (mặc định) và **1080p**, đều tải hình và tiếng riêng rồi ghép (không mã hoá lại); 1080p không tải được thì tự dùng 720p và báo. Nguyên nhân chính: bản 2.6.0 ghép yt-dlp 2026.12.6 với bộ giải thử thách yt-dlp-ejs 0.8.0 (bản đó cần 0.9.0) nên YouTube giấu định dạng và lượt tải hỏng thất thường; nay dùng 0.9.0 và bỏ ghim cứng để nút Cập nhật trình tải YouTube nâng cả hai cùng lúc. Đã tải thử đề thi thử Speaking của Gwen TV, Summer TOEIC, Summit TOEIC, TOEIC thầy Long (720p và 1080p) và Liên TOEIC (50 phút): cả 5 đạt. Máy nâng từ 2.6.0 lên vẫn giữ bộ máy cũ: trang Thêm đề báo ngay "Trình tải YouTube cần cập nhật", bấm **Cập nhật trình tải YouTube** một lần (cần mạng).
- **Xoá dữ liệu còn sót ảnh từ vựng:** thêm hai lựa chọn xoá sách Từ điển Hình ảnh đã nhập (kể cả các bản sách cũ) và bài học, bộ đề đã thêm; trang tự tải lại sau khi xoá.

### Phát âm
- **Cài đặt → Phát âm → Nút "Nghe chậm":** chọn 0,6×, 0,7×, 0,8× hoặc 0,9× (mặc định 0,8×, trước luôn là 0,6×); nút chậm ở thẻ từ, ôn tập, Từ điển Hình ảnh ghi đúng tốc độ đã chọn. Tốc độ đọc thường có thêm 0,9×.

## [2.6.0] — 2026-12-17

Lịch sử làm bài trực quan cho cả bốn kỹ năng, lời thoại bài nghe ở phần đáp án, gói sách tách theo từng sách, nhập lại gói không xung đột, và sửa chữ, logo vỡ nét trên màn rời tỉ lệ 100%.

### Lịch sử làm bài và tiến bộ
- **Tiến độ → Lịch sử làm bài:** tóm tắt 90 ngày (lượt, câu, tỉ lệ đúng, thời gian luyện) và bốn tab: **Gần nhất** (dòng thời gian theo ngày, huy hiệu tỉ lệ đúng theo màu), **Theo Part** (ô từng Part có đường xu hướng, chênh so với lượt trước, thời gian mỗi câu, Part "Nên luyện", biểu đồ Listening và Reading theo tuần), **Theo bộ đề** (thẻ có đường xu hướng, lượt gần nhất, tốt nhất, tổng thời gian), **Hay sai** (Part sai nhiều nhất, câu sai từ 2 lượt trở lên, bấm để xem lại đúng câu).
- **Nhờ AI phân tích:** sao chép bản tóm tắt số liệu (không chép chữ của đề) để dán cho Claude, ChatGPT… nhờ chỉ điểm yếu và lập kế hoạch luyện.
- **Nói & Viết → Bài đã làm:** khung **Tổng quan theo dạng câu** (điểm trung bình một câu theo thang rubric của từng dạng Q1–11, Q1–8, đường xu hướng, dạng nên luyện), biểu đồ điểm quy đổi Speaking và Writing theo thời gian, nút nhờ AI phân tích.
- **Phòng thi:** danh sách "Các lần thi" ghi số phút làm bài; bảng "Mọi lần làm đề này" bấm ngày để mở lần đó.
- Mỗi lượt tính tối đa 3 giờ vào tổng thời gian luyện, để lượt bỏ quên không nộp không làm phình số giờ.

### Đề thi và đáp án
- Màn đáp án và xem lại hiện **lời thoại bài nghe**: mở sẵn ở câu đầu đoạn Part 3–4, câu sau ghi "giống câu N", số câu đánh dấu trong lời thoại tô đúng câu đang xem.
- Lệnh `content.mjs explain` để AI khác hoàn thiện lời giải theo số câu; khuôn lời thoại, lời giải ở `docs/agent/de-thi.md` mục 10.
- Nhập lại gói đề vào buổi đã có: giữ lời giải, lời thoại, đáp án máy có mà gói để trống; gói khác đáp án thì theo gói và báo số câu.

### Từ điển Hình ảnh và từ vựng
- Chọn từ thì tô sáng trên tranh (mặt nạ, khung, thẻ tên) và tự cuộn tới chỗ đó; The Oxford Picture Dictionary bản 2 với nghĩa Việt dưới từng nhãn.
- Thẻ ôn và chi tiết từ có khung ảnh nhỏ khoanh số hoặc chỗ in của từ, bấm để mở trang sách và tô sáng.
- Gói sách tách theo từng sách (`visual-dict.mjs pack --book 4800|oxford`); nhập gói một sách giữ nguyên sách kia; thẻ tạo từ bản sách cũ tự tra lại theo chữ.

### Giao diện và sửa lỗi
- Màn rời tỉ lệ 100% (22–27 inch) và khi bật giảm trong suốt: thanh đầu trang dùng nền đặc, chữ và logo không còn mờ hay vỡ nét (một số card AMD); logo vẽ đúng 32 px. Phông dự phòng có chân dùng Cambria thay Georgia (Georgia tách dấu tiếng Việt).
- Audit UI/UX phòng thi, luyện theo Part, Nói & Viết: đồng hồ khi luyện phần nghe, phím tắt, cảnh báo khi rời bài đang làm, bỏ chữ ETS trên giao diện, hộp xác nhận làm lại câu, trang Ôn tập rỗng có lối thêm từ.

## [2.5.0] — 2026-12-16

Bản v8: sửa các lỗi đang làm hỏng tính năng, giọng đọc nhanh hơn, gom thêm đề và luyện đề vào một trang, chuẩn bị Oxford trỏ ảnh, cài đặt chắc chắn hơn và điều hướng gọn lại.

### Sửa lỗi đang hỏng (v8-0)
- **Từ điển Hình ảnh:** nút nghe, nghe chậm và nghe câu ví dụ phát lại được (trước đó gọi một hàm không tồn tại nên im lặng).
- **Ghi chú:** không còn mất chữ chưa lưu khi bấm sang ghi chú khác, gõ ô tìm, đổi bộ lọc hay bấm Ghim lúc đang viết.
- **Đề dạng phiếu trả lời** (đề in PDF, không có chữ): không mở quiz trống nữa; có dòng nói rõ câu hỏi nằm ở đâu.
- **Oxford:** bước gộp giữ số chú thích trên tranh, id ổn định, không ghi đè dữ liệu Stage nếu không có `--force`.
- **Cập nhật Nhịp** ghi tệp mới rồi mới đổi tên, bị ngắt giữa chừng không để lại tệp cụt. Trình cài Nói & Viết báo ngay máy chưa hỗ trợ (Mac Intel, macOS dưới 14, Windows ARM64) thay vì chạy rồi hỏng.
- **Kiểm thử:** test cài đặt macOS kín (không gọi mạng thật); CI chạy trên cả Windows và Ubuntu.

### Giọng đọc nhanh (v8-1)
- Bộ máy nạp sẵn giọng Kokoro ngay khi khởi động và giữ trong bộ nhớ 30 phút (trước là 5); mỗi tệp mô hình chỉ kiểm SHA-256 một lần cho tới khi tệp đổi; âm đã có trong bộ đệm được trả trước khi phiên âm.
- ONNX dùng tối đa 4 luồng và không quay chờ, nên ít tranh CPU khi đang ghi âm.
- Trình duyệt: giọng Mỹ/Anh không còn chờ danh sách giọng hệ điều hành (tới 1,5 giây trên máy không có giọng); bấm sang thẻ khác thì lượt tải cũ bị huỷ; thẻ ôn tải trước giọng của thẻ kế tiếp; đoạn dài phát câu đầu ngay rồi nối các câu sau, không còn rơi về giọng máy khi dài hơn 800 ký tự.
- **Nạp giọng Kokoro nhanh hơn:** lần đầu nạp, bộ máy lưu bản mô hình đã tối ưu cho chính máy này (`tts-optimized/` trong thư mục dữ liệu, gắn với SHA-256 của mô hình, phiên bản onnxruntime, hệ điều hành và loại CPU), các lần sau nạp thẳng bản đó, nhanh gần gấp đôi (máy ảo 4 nhân: khoảng 0,9 s còn 0,5 s), giọng không đổi. Không lưu được hoặc bản lưu hỏng thì dùng mô hình gốc và dựng lại; xoá giọng đọc thì xoá cả bản này. fp16 vẫn là mặc định.

### Đề & sách, luyện đề (v8-2)
- Trang **Đề & sách** thay trang Bài tập, với một nút **Thêm** (Dựng đề từ tệp, Bảng đề, Nhập gói .zip tự nhận đề hay sách, Nhờ trợ lý, Ghi điểm bài làm trên giấy) và ba tab Đề thi · Bài tập buổi học · Sách. Đường dẫn cũ `#/practice` vẫn mở được.
- Mỗi đề là một thẻ: số câu, điểm lần cuối, số lỗi chưa sửa, nút **Thi thật**, **Luyện theo Part**, **Xem lại lần cuối** và menu ⋯. Từ trang Hôm nay tới câu đầu của đề chưa làm còn 2 lần bấm.
- Xem lại được mọi lần thi; **Lỗi của đề này** mở Sổ lỗi sai đã lọc theo đề, **Mở bài** đưa về đúng câu; đề tự chấm khoá ô điểm tay; "Có giải thích ngay" là lựa chọn của Luyện, chỉ hiện khi đề có chữ.
- Mở bằng `index.html` thì nút nhập vẫn hiện và nói rõ cần mở bằng biểu tượng Nhịp; lỗi nhập gói đề viết lại bằng lời dễ hiểu.

### Từ điển Hình ảnh: Oxford trỏ ảnh (v8-3, lô 0: mã, chưa có dữ liệu)
- **Khuôn toạ độ** (`tools/lib/oxford-geo.mjs`, `js/domain/visual-dict.js`): mỗi từ Oxford giữ `no`, id `ox<trang>_<no>`, thêm tuỳ chọn `marks` (tâm số trên tranh, 0–1, có thể ở trang đối diện) và `focus` (khung hình, cắt bằng CSS khi hiển thị, không thành tệp ảnh). `oxford-merge` và catalog (Node, Python) mang theo; ứng dụng làm sạch khi nạp, thiếu thì hiện như cũ.
- **Trang sách:** nút tròn trên từng số, chọn từ thì khoanh số và mờ số khác, rê chuột hoặc Tab vào dòng danh sách thì số sáng lên; dùng được bằng bàn phím, tôn trọng giảm chuyển động. **Tấm lọc đỏ** ở trang Oxford ẩn danh sách từ, chỉ còn số.
- **Mặt sau thẻ ôn:** tra đúng mục nguồn của thẻ (`vdRefs`, nhãn sách, nghĩa) thay vì mục đầu cùng chính tả, ghi đúng tên sách; mục Oxford có vùng thì hiện khung nhỏ của trang với vùng được viền.
- **Kiểm và công cụ soạn:** `node tools/visual-dict/oxford-check.mjs` (mỗi số có chấm, không chấm mồ côi, vùng chứa chấm, độ phủ từng trang); `#/visual-dict?toado=1` in toạ độ và đoạn JSON để chép tay, không lưu gì.
- **Sửa nhỏ:** mỗi Phần Oxford có tên riêng ("Oxford · Phần 2 · …") và nút "Nhập Phần"; nhập bộ của sách thứ hai gộp nghĩa mới vào thẻ đã có (kèm nguồn) thay vì bỏ qua; câu ví dụ ghi "Ví dụ do trợ lý soạn".

### Cài đặt chắc chắn (v8-4)
- **Một chỗ tìm và tắt Nhịp đang chạy (`tools/install.mjs --chi-tat`):** trình cài và trình gỡ Nhip-Setup.exe gọi `install.mjs` (cùng `stopRunning`, `stopLeftoverProcesses` với gói zip, macOS và `--uninstall`, so cả đường dẫn 8.3) thay cho đoạn PowerShell riêng trong `nhip-setup.ps1`; không đụng chính mình và trình gỡ cha.
- **Một chỗ gọi Windows PowerShell (`tools/lib/ps.mjs`):** trình cài, hộp thoại, OCR, Office, giọng Windows và kiểm tra chính tả đều bỏ `PSModulePath` của PowerShell 7 ở cùng một chỗ.
- **Cookie đăng nhập theo cổng (`nhip_token_<cổng>`):** hai Nhịp ở hai cổng (vd. bản cài và bản chạy thử) không còn đăng xuất lẫn nhau; tên cũ vẫn được nhận.
- **`tools/server.mjs --data <thư mục khác>`** không còn nhận Nhịp đang chạy ở cổng đó (của thư mục dữ liệu khác) là mình: báo và thoát 1.
- **Cập nhật xoá tệp mã của bản trước mà bản mới đã bỏ** (gói zip, macOS), chỉ trong danh sách thư mục mã; không bao giờ đụng `du-lieu`, `tai-lieu`, bài học, `.tmp`, mô hình, `engine/.venv`; kho mã nguồn (có `.git`) không bị dọn.
- **Cài dở không còn chặn lần cài lại (CAI-1):** trình cài ghi dấu `.nhip-cai-dat.json` (kèm `dangCai`) trước khi chép, và nhận thư mục chỉ chứa tệp của gói (kể cả tệp `.moi` chép dở) do lần cài hỏng trước để lại, nên chạy lại trình cài là chép tiếp thay vì từ chối "không phải thư mục Nhịp".
- **Ổ đầy (CAI-2):** trình cài kiểm chỗ trống trước khi chép (phần còn thiếu cộng 32 MB dự phòng) và báo số MB cần và còn; ổ đầy giữa chừng (`ENOSPC`) thì trình cài và trình gỡ báo bằng tiếng Việt thay cho dòng lỗi Node, giữ tệp đã chép để lần sau chép tiếp.
- **Cổng 5180 bị chương trình khác giữ (CAI-4):** `tools/server.mjs` thoát mã 3 khi cổng bận hoặc bị hệ điều hành giữ riêng (`EADDRINUSE`, `EACCES`), kèm câu báo tiếng Việt; `tools/launch.mjs` tự thử cổng trống kế tiếp trong 5180–5189, báo "Cổng X đang bận: dùng cổng Y.", hết cổng thì liệt kê các cổng bận.
- **"node" trên PATH là tệp bọc `node.cmd` (CAI-5):** `Cai-dat-Nhip.cmd`, `Go-cai-dat-Nhip.cmd` (bước gỡ) và `Nhip.cmd` gọi node đó bằng `call`, nên không còn dừng im lặng sau khi node chạy xong; `runtime\node.exe` vẫn gọi thẳng.
- **Gỡ được thư mục cài dở của bản cũ (phần còn lại của CAI-1, #63):** trình gỡ nhận thư mục chỉ chứa tệp của gói, chưa có dấu `.nhip-cai-dat.json`, do trình cài 2.4.0 trở về trước bị dừng giữa chừng để lại, và chỉ xoá đúng các tệp đó. Trước khi xoá, trình gỡ ghi dấu vào thư mục, nên lượt xoá dữ liệu của "gỡ sạch" và lần gỡ lại (kể cả bằng tệp gỡ cũ trong thư mục đó) vẫn nhận ra. Thư mục có tệp lạ vẫn bị từ chối như cũ.
- **Kiểm bộ cài trên nhiều máy thật hơn (#53):** CI chạy luồng cài đến gỡ trên Windows Server 2022, 2025 (thư mục có dấu cách và chữ Việt), macOS 15 và 26; job mới `tinh-huong` (`tools/install-cases-e2e.mjs`) thử gói tải từ mạng, Node.js cũ, `node.cmd`, nâng cấp từ bản trước, cài dở, ổ gần đầy, proxy, tài khoản thường và máy chưa hỗ trợ Nói & Viết (cả Windows ARM64, Mac Intel). Bảng tình huống và phần cần kiểm tay trước khi phát hành: `docs/kiem-thu-cai-dat.md`.

### Điều hướng (v8-5)
- Năm nhóm: **Hôm nay** (Hôm nay, Lịch & buổi học) · **Luyện** (Ôn tập, Đề & sách, Nói & Viết, Sổ lỗi sai) · **Kho** (Từ vựng, Từ điển Hình ảnh, Ghi chú) · **Tiến độ** · **Khác**. Mỗi trang một tên ở thanh điều hướng, tiêu đề, Ctrl K và Hướng dẫn; đường dẫn cũ vẫn mở được, Ctrl K tìm theo tên cũ vẫn ra trang.
- Đổi tên: Hành trình → Hôm nay, Lịch học → Lịch & buổi học, Ghi chú & Viết → Ghi chú, Nhật ký viết → Nhật ký tiếng Anh, Sổ từ vựng → Từ vựng, Lỗi sai → Sổ lỗi sai, Phương pháp → Phương pháp học, menu ⋯ → Khác, nút + → Tạo mới.
- Lịch chọn ngày trong tháng không vẽ lại cả trang; số trên thanh điều hướng chỉ tính lại khi dữ liệu đổi; trang Tiến độ giữ chỗ trước khi số liệu về.
- Không gọi Google Fonts nữa: chữ dùng phông của máy (Be Vietnam Pro, Newsreader, JetBrains Mono nếu máy đã cài).

### Tài liệu
- `docs/ke-hoach.md` là kế hoạch hiện hành duy nhất (v8); các kế hoạch cũ chuyển vào `docs/luu-tru/` và `engine/docs/luu-tru/`.

## [2.4.0] — 2026-12-13

### Phát âm tự nhiên & giọng Neural offline (Kokoro-82M)
- **Tầng 1 — Xếp hạng giọng trình duyệt & ưu tiên bản ghi người thật (`js/core/speech.js`, `js/core/store.js`, `js/features/settings.js`):** bật mặc định `preferRecordings: true`; viết lại `voiceTier`/`voiceScore` ưu tiên giọng `Natural`/`Neural`/`Multilingual`/`Premium`/`Enhanced`/`Siri` hơn `Google` và hơn giọng Windows SAPI5 cũ (David/Zira) hoặc `eSpeak`, không ép nấc tốc độ SAPI5 lên giọng Windows Natural; thêm tuỳ chọn tắt sẵn `allowOnlineSentences` cho phép Edge Natural/Google đọc cả câu ví dụ khi người học bật; hiện cảnh báo nhẹ khi máy chỉ có giọng SAPI5 cũ.
- **Tầng 2 — Giọng Neural offline Kokoro-82M ONNX trong bộ máy Nói & Viết (`engine/src/toeic_grader/tts/`, `web/api.py`, `js/core/sw.js`, `css/pages.css`):** không thêm dependency ngoài (dùng sẵn `onnxruntime`, `soundfile`, `numpy` và CMUdict trong `engine/`); bộ chuyển phiên âm G2P thuần Python (`phonemize.py`, bảng 115 token IPA chuẩn Kokoro hỗ trợ Mỹ/Anh, số, tiền tệ, phần trăm, từ ghép), bộ tải & chạy model (`kokoro.py`, kiểm SHA-256 + kích thước từ commit cố định của `onnx-community/Kokoro-82M-v1.0-ONNX` với `fp16` ~156 MB làm mặc định / `int8` ~88 MB tuỳ chọn nhẹ và 5 giọng `af_heart`, `af_bella`, `am_michael`, `bf_emma`, `bm_george`, cache WAV 24 kHz trên đĩa), 5 route `/api/tts*` kèm xác thực `X-Engine-Key`, bộ đệm LRU Blob URL trên frontend và bảng quản lý/tải/nghe thử trong `#/settings#phat-am`.
- **Kiểm thử phát âm mới (`engine/tests/test_tts.py`, `tools/tests/speech-v7-3.test.mjs`, `tools/tests/app-v2.test.mjs`):** kiểm offline hoàn toàn (mock ONNX/tải file) cho G2P, SHA-256 downloader, cache WAV, route `/api/tts*`, xếp hạng giọng và rơi êm về Web Speech khi bộ máy tắt hoặc lỗi.

### Ổn định trình cài, trình mở và gỡ cài đặt
- **Chống bấm đúp & xác minh cổng Nhịp (`tools/launch.mjs`, `tools/server.mjs`):** khoá tệp nguyên tử `du-lieu/.launch.lock` (`wx`, kiểm PID còn sống, hết hạn sau 90 giây) tránh mở hai máy chủ song song; khi dò cổng 5180 xác minh chữ ký Nhịp (`X-Nhip-Server: 1` trên `/` và `/api/sw-status`, `<meta name="nhip-server">`, JSON `/api/sw-status`, dự phòng 401 bản cũ).
- **Cập nhật & gỡ cài đặt an toàn hơn (`tools/install.mjs`, `tools/lib/setup-iss.mjs`, `tools/setup/nhip-setup.ps1`, `tools/package.mjs`):** gọi `stopLeftoverProcesses` khi cài đè/cập nhật; tên thư mục gom vào Thùng rác thêm giây (`HH.mm.ss` kèm hậu tố `-2…` khi trùng); trình cài một tệp chặn chạy song song "Mở Nhịp TOEIC ngay" và "Cài thêm Nói & Viết" ở trang cuối, đồng thời dọn sạch tệp `.ps1` tạm sau khi chạy; `nhip-setup.ps1` bắt `PathTooLongException` / lỗi vượt giới hạn đường dẫn Windows trả mã `6` và giữ nguyên dữ liệu học; `Go-cai-dat-Nhip.cmd` kiểm `errorlevel` sau từng lệnh `copy /y`; `Go-cai-dat-Nhip.command` trên macOS chuyển `cd /tmp || true` trước khi gỡ.
- **Cài thêm Nói & Viết (`Cai-dat-Noi-Viet.cmd`):** khi tự tải `uv` từ GitHub, ép TLS 1.2, giới hạn thời gian 60 giây và thử lại 2 lần (3 lượt tải) kèm hướng dẫn kiểm tra mạng/VPN.

### Máy chủ, sao lưu và bộ máy Nói & Viết
- **Khởi động lại bộ máy từ giao diện (`#/sw`, `POST /api/sw-restart`):** thêm nút **Khởi động lại bộ máy** cạnh **Kiểm tra lại**; máy chủ kiểm đủ cổng bảo vệ (`Host`, `Origin`, cookie `nhip_token`, `X-Nhip: 1`), chặn HTTP 409 khi đang cài/cập nhật `yt-dlp` hoặc đang xoá dữ liệu; `engine.restart()` chạy single-flight và `engine.probe()` hỗ trợ cả trạng thái `error`/`stopped`; `POST /api/reset` cũng chặn HTTP 409 khi `youtubeSetup` đang chạy.
- **Sao lưu đám mây an toàn (`tools/lib/cloud-backup.mjs`):** dùng `fs.realpathSync.native` + `lstatSync` chặn symlink/junction thoát thư mục sao lưu; thay đổi tên kép bằng `renameAtomicSync` kèm thử lại khi gặp `EBUSY`/`EPERM` trên Windows; sao lưu SQLite an toàn WAL bằng `VACUUM INTO` thay cho `copyFileSync`.

### Sửa lỗi (P0/P1/P2)
- **Ô "Cài thêm Nói & Viết" ở cuối trình cài báo `os error 448` ("untrusted mount point"):** Inno Setup 6.7 bật RedirectionGuard cho trình cài, và mọi chương trình nó mở (Cai-dat-Noi-Viet.cmd, Nhịp mở từ trang cuối) bị cấm đi qua junction do người dùng tạo. uv lại để Python 3.12 sau một junction như vậy (`%APPDATA%\uv\python\cpython-3.12-…`), nên `uv sync` và bộ máy Nói & Viết hỏng. Trình cài chạy theo người dùng, không nâng quyền, nên nay tắt RedirectionGuard (`RedirectionGuard=no`, chỉ khi dựng bằng Inno ≥ 6.7). Với bản 2.3.3 đã cài: nhấp đúp `Cai-dat-Noi-Viet.cmd` trong thư mục Nhịp là cài được.
- **Đồng bộ & phiên kết nối (`remote.js`, `store.js`, `core/sw.js`, `core/upload.js`):** thêm `TA.remote.reauth()` single-flight khi gặp HTTP 401; `dropOutbox()` luôn xoá hàng đợi kể cả khi `!stashed`; lưu và đối chiếu `baseRev` qua `/api/health` tránh ghi đè mù lên dữ liệu mới hơn trên máy chủ; chặn race `visibilitychange`/`storage` trong `store.js`; tải tệp chia khúc giữ nguyên phiên đã lưu (`keepSaved`) khi gặp 401 để tiếp tục sau tải lại trang hoặc reauth.
- **Miền học tập (`stats.js`, `exercises.js`, `srs.js`):** tính mạch Trôi chảy theo ngưỡng chép chính tả `p.best >= 0.9`; so sánh `>= today` ở ôn xoáy lỗi sai và FSRS relearn chống cộng đúp khi đổi múi giờ lùi ngày.
- **Các trang tính năng:** `exam.js` vá tại chỗ thanh câu hỏi giữ nguyên thanh âm lượng khi đang kéo; `mistakes.js` và `quiz.js` chặn bấm đúp (`e.detail > 1`), thêm `ctx.guard` và chốt màn `drillDone` khi thoát sớm; `shared/forms.js` gắn lại `bindPicker` sau khi vẽ lại; `dictation-new.js` dùng bộ đếm `seq` chống race `probeMedia`; `features/upload.js` chặn tệp 0-byte/thư mục và tự `reauth` khi 401; `visual-dict.js` khoá nút nhập gói, thêm `ctx.guard` và tự `reauth` 401; `sw-speaking-practice.js` thêm xử lý `error` cho video và watchdog cho `speakText`; `sw-writing-practice.js` dùng `Array.from` tránh cắt đôi emoji/surrogate pair; `sw-grade.js` hiện lại thanh tiến độ khi thử lại và tách riêng 2 `pollTimer`; `sw-library.js` bảo vệ `tasks.writingSending` bằng `ctx.guard`.
- **Cập nhật hỏng "Cài đặt chưa xong" (EBUSY) khi `runtime\node.exe` đang bị khoá** (phần mềm diệt virus quét tệp vừa chép, tiến trình Nhịp vừa thoát): trình cài không ghi lại tệp giống hệt (node.exe cùng bản) và thử lại tới khoảng 10 giây khi Windows tạm khoá tệp.
- **Rà lại bản ổn định P0–P2 (PR #49):** thanh tiến độ khi tải tệp đề và khi đánh mốc chép chính tả đứng yên (còn đặt `width` trong khi thanh vẽ bằng `--pct`); huỷ rồi tải lại giọng Kokoro để hai luồng tải ghi chung tệp `.part` và báo sai SHA-256, lỗi mạng kiểu `IncompleteRead` làm trạng thái kẹt ở "đang tải" (mỗi lượt tải có cờ huỷ, số thứ tự và tệp `.part` riêng; mọi lỗi đều trả trạng thái); `GET /api/sw-status` bật lại bộ máy giữa lúc xoá dữ liệu Nói & Viết, khi máy chủ đang tắt, và chạy lại liên tục bộ máy hỏng (nay thử lại thưa 30 giây); `POST /api/sw-restart` giết bài đang chấm (nay 409 khi bộ máy bận); trang ôn tập ẩn thanh điều hướng theo lượt ôn cũ (chế độ tập trung tính sau khi vẽ trang); thay đổi chưa lưu từ lần trước bị bỏ lặng lẽ khi máy chủ mới hơn, và nếu gửi phần an toàn lỗi thì lại gửi mù cả phần cũ (nay cất ở `nhip-toeic:outbox-bo-qua`, báo người học, chỉ thử lại phần an toàn); thư mục sao lưu là liên kết (như `~/Dropbox` trên macOS) bị từ chối (nay theo tới đường dẫn thật, đích nguy hiểm vẫn bị chặn).
- **`Cai-dat-Noi-Viet.cmd` mở từ trình cài (32-bit) tưởng máy là 32-bit:** nay đọc `PROCESSOR_ARCHITEW6432`, và bỏ `PSModulePath` của PowerShell 7 trước khi gọi Windows PowerShell; báo lỗi nêu ba nguyên nhân hay gặp (mất mạng, Nhịp đang mở, uv quá cũ). Nhật ký trình cài ghi cả đầu ra bước dựng nội dung.
- **Gỡ cài đặt giữ thư mục "Dữ liệu học …"** (bản dữ liệu cũ mà bản cài trước để lại) và báo rõ thư mục còn đó, kể cả khi "gỡ sạch".

### Giao diện & Chuyển động (v7-5)
- **Tuỳ chọn Chuyển động (`Cài đặt → Giao diện`):** ba mức **Đầy đủ**, **Nhẹ**, **Tắt** lưu ở `settings.motion` (giữ `SCHEMA = 4`), áp `data-motion` trước lần vẽ đầu (`js/boot.js`), luôn tôn trọng `prefers-reduced-motion` và tắt hoàn toàn trong phòng thi (`#/exam/*`) và phòng luyện Nói & Viết (`#/sw/*`).
- **Tối ưu hiệu năng & phản hồi (`motion.js`, `router.js`, `ui.js`, `css/*.css`):** đồng nhất `--media-bg` giữa sáng và tối; thêm `@font-face` `size-adjust` giảm CLS; chuyển thanh tiến độ/biểu đồ sang `scaleX(var(--pct))` và skeleton composite; bật View Transitions có điều kiện (tắt ở phòng thi/SW); toast tạm dừng khi rê chuột/focus và thoát cùng cạnh; panel/menu có thể ngắt mượt; `countUp` chỉ chạy khi `ctx.animate && TA.motion.isFull()`; lật thẻ chỉ kích hoạt khi bấm chuột trên Ôn tập; bổ sung `100dvh`, `safe-area-inset-bottom`, `overscroll-behavior: contain`, hit-area ≥ 24 px và `@media print`.

### Kiểm thử
- **Unit & tích hợp mới:** thêm `tools/tests/p0-p1-p2-stability.test.mjs`, `tools/tests/v7-5-motion.test.mjs`, `tools/tests/persona-24-chaos.test.mjs` (24 kịch bản Persona & Chaos) và cập nhật Test 21 trong `tools/tests/ux-audit-desktop.test.mjs`.
- **Playwright:** mở rộng `tools/ui-smoke.py` kiểm 12+1 khung hình (gồm zoom 150%/200%, `--file-mode`, đo CLS < 0,05, sáng/tối, 3 mức chuyển động) và `tools/features-e2e.py` (tự khởi chạy máy chủ tạm khi bỏ trống `--url`, bổ sung `#/visual-dict`, `#/sw/*` và kịch bản Chaos).

### Thay đổi
- **Từ điển Hình ảnh có thêm sách thứ hai: The Oxford Picture Dictionary (Anh–Việt).** Sách chung thư mục, chung catalog và chung gói sách với 4800 Visual TOEIC: 12 Phần (Stage 11–22, ghi `book: "oxford"`), 128 chủ đề, 3340 từ; trang hiện ảnh gốc song ngữ, danh sách từ bên cạnh (nghĩa hiện đại, IPA, câu ví dụ, nghĩa in trong sách khi khác). Nhãn, dòng nguồn trên thẻ và tag (`oxford-pd`) theo từng sách; ô chọn chủ đề ghi đúng số trang in. Công cụ: `extract --pages --page-offset` (ghi gộp manifest), `tools/visual-dict/oxford-merge.mjs`.
- **Gặp lại trong đề.** Mặt sau thẻ ôn và ô chi tiết của Từ điển Hình ảnh hiện câu thật có chứa từ (kể cả dạng biến đổi, cụm nhiều từ) trong các bài **đã làm xong**: câu Part 5 điền lựa chọn đúng (câu chưa có đáp án thì bỏ, không đoán), đoạn văn Part 6/7 tách câu, câu hỏi Part 3/4/7; tô từ, ghi đề và Part. Đề chưa làm không bị lộ. Chỉ đọc dữ liệu trên máy (`js/domain/contexts.js`).
- **Từ điển Hình ảnh: từ trùng giữa hai sách.** "Đã có trong sổ" dùng chung luật cùng-từ với hộp Bộ từ (từ + loại từ: *check in* (động từ) không bị coi là *check-in* (danh từ)). Ô chi tiết có khối **Cũng có ở N chỗ khác** (vd. *trunk*: cốp xe, thân cây, vòi voi, bấm để mở đúng trang) và nút **Thêm nghĩa này vào thẻ** khi thẻ đã có thiếu nghĩa đó (lịch ôn giữ nguyên). **Thêm cả trang** gộp mục cùng từ trên trang thành một thẻ đủ nghĩa thay vì bỏ mục sau.
- **Từ điển Hình ảnh: nghĩa Việt phủ trên trang tự vừa ô.** Cỡ chữ chọn theo từng ô (xuống dòng ở khoảng trắng, không bẻ giữa chữ); ô quá chật thì nới ngang trong trang thay vì cắt chữ. Trước đây khoảng 1/5 số ô ở màn 1440 px bị cắt mất chữ.
- **Công cụ dựng sách (`tools/lib/visual-dict-render.py`):** tranh minh hoạ cắt rộng, có bối cảnh, lấy từ trang đã Việt hoá có in nghĩa (không dính chữ Hàn) và tự che theo `data/crop-masks.json`. Ô ghi chú chật (chữ Việt dài hơn chữ Hàn) giãn sang phần giấy trống, nên chữ đều cỡ với các ô cùng cột.

## [2.3.3] — 2026-12-11

### Sửa lỗi
- **Trình cài một tệp tắt Nhịp đàng hoàng trước khi cài đè, trước khi gỡ:** lệnh tắt gửi mã thông báo bằng cookie của phiên HTTP; trước đây Windows PowerShell 5.1 bỏ header Cookie nên máy chủ trả 401, Nhịp không được lưu và đóng CSDL mà bị tắt cưỡng bức.
- **Thư mục cài có đường dẫn tên ngắn 8.3** (như `C:\Users\ABC~1\…`): Nhịp chạy từ dạng đường dẫn nào cũng được nhận là của bản cài, nên cài đè khi đang chạy không còn bị Restart Manager chặn.

## [2.3.2] — 2026-12-11

### Thay đổi
- **Nhịp mở trong cửa sổ riêng thay vì thẻ trình duyệt:** lối tắt và `Nhip.cmd` mở Nhịp bằng chế độ ứng dụng của Edge (hoặc Chrome) khi máy có, không thì dùng trình duyệt mặc định như trước. Muốn dùng thẻ thường: đặt biến `NHIP_MO_TAB=1` hoặc tạo tệp trống `du-lieu/.mo-bang-tab`.

## [2.3.1] — 2026-12-11

Bản sửa lỗi cho 2.3.0: cài đè lên thư mục có CSDL của bản cũ khác (lỗi `no such column: date`) nay mở được; gỡ cài đặt trung thực và gỡ lại được trên cả Windows lẫn macOS; dữ liệu học không còn có thể bị xoá vĩnh viễn khi "gỡ sạch".

### An toàn dữ liệu khi gỡ, khi cài
- **"Gỡ sạch" không còn có thể xoá vĩnh viễn mà báo khôi phục được:** Windows xoá thẳng (không vào Thùng rác) khi dữ liệu lớn hơn sức chứa Thùng rác, ổ đặt "xoá thẳng" hay đường dẫn quá dài, mà vẫn báo xong. Trình gỡ của gói zip nay kiểm trước như trình cài một tệp: không an toàn thì giữ nguyên dữ liệu học, nói lý do, không xoá gì; chuyển xong thì kiểm lại mục có thật trong Thùng rác, không thấy thì nói thẳng là có thể đã mất, không nói "khôi phục được".
- **Chuyển dữ liệu TOEIC Grader cũ:** không còn chép bộ nhớ đệm của nhà phát triển (`dev-cache`, có máy tới 7 GB) và `mcp_last_call.json`; vẫn chép bài làm, đề, mô hình (khỏi tải lại). Bản gốc giữ nguyên.

### Bộ cài macOS
- Hộp thoại lỗi của trình mở tự đóng sau 10 phút (trước chờ tới 24 giờ); `runtime/node` tải về mà không chạy được thì bị xoá và dùng Node.js trên máy, không gắn tệp hỏng vào ứng dụng và trình gỡ; mọi bước tải, giải nén báo lỗi thật; tải có giới hạn thời gian và thử lại.
- Gỡ: tắt tiến trình còn sót của đúng bản cài; thư mục cài đã mất thì vẫn dọn ứng dụng trong ~/Applications trỏ vào nó.
- Máy chip Apple chạy Terminal qua Rosetta vẫn tải bản arm64; cần macOS 13.5 trở lên (Node.js 24), máy cũ hơn được báo rõ thay vì "kiểm tra kết nối mạng"; hướng dẫn mở khi macOS chặn tệp tải về (Gatekeeper) và khi Terminal hỏi quyền thư mục Downloads.

### Gỡ cài đặt & khởi động trên Windows
- **Nhịp không mở được sau khi cài đè lên bản cũ khác (lỗi `no such column: date`):** `du-lieu/nhip.db` do một bản cũ cùng thư mục tạo có bảng `notes` khác cấu trúc, máy chủ dừng ngay khi mở CSDL. Nay máy chủ tự nâng cấp mọi bảng lệch cấu trúc: giữ nguyên bản gốc thành `<bảng>_cu_<ngày giờ>`, chép lại các dòng đọc được, ghi một dòng vào nhật ký; mở chỉ đọc (MCP) không bao giờ sửa CSDL.
- **Trình gỡ:** tắt cả tiến trình còn sót của đúng bản cài này (trình mở đang chờ hộp thoại lỗi, bộ máy Nói & Viết mồ côi) trước khi xoá; chỉ gỡ lối tắt và mục Cài đặt → Ứng dụng khi tệp ứng dụng đã xoá hết, còn tệp bị giữ thì báo "Gỡ chưa xong" và giữ tệp gỡ để thử lại sau khi khởi động lại máy; thư mục bị khoá không còn làm trình gỡ văng lỗi giữa chừng.
- **Trình mở:** rời thư mục cài ngay khi chạy và tự đóng hộp thoại lỗi sau 10 phút, nên không còn giữ khoá `runtime\node.exe` hàng giờ.
- Lời báo "Đóng cửa sổ Nhịp (cửa sổ đen)" chỉ còn cho bản cũ có cửa sổ; bản chạy ngầm được hướng dẫn đóng thẻ trình duyệt hoặc khởi động lại máy.

### Từ điển Hình ảnh: gói sách một tệp
- `node tools/visual-dict.mjs pack` gói dữ liệu sách bạn tự dựng thành một tệp zip; ở máy cài, **Từ điển Hình ảnh → Nhập gói sách…** nhập vào `tai-lieu/visual-toeic/` (chế độ máy chủ). Máy chủ kiểm chặt gói (danh sách tệp cho phép, chữ ký ảnh, chống zip-slip, trần 1 GB), dựng lại `catalog.js` từ JSON thay vì chạy mã trong gói, thay thư mục một lần và giữ bản cũ `visual-toeic.cu-<ngày giờ>`. Không gọi mạng.

- **Trang chỉ có danh sách từ:** Stage dựng bằng cách chép từ (không đo ô trên tranh) hiện ảnh trang gốc, dòng báo "chưa Việt hoá trên tranh" và đủ danh sách từ; chip đầu trang đếm riêng trang đã Việt hoá và trang chỉ có danh sách từ.
- **Công cụ dựng dữ liệu sách:** `node tools/visual-dict.mjs catalog` dựng lại `catalog.js` bằng Node (không cần Python, kết quả trùng khít bản Python); `… words-merge --in <thư mục lô> [--dry-run]` gộp các lô từ đã chép thành `data/stage-NN.json`, kiểm chặt trước khi ghi (từ loại, nghĩa, ví dụ, IPA, không sót chữ Hàn, trang thiếu trong Stage) và không bao giờ ghi đè Stage dựng tay có ô trên tranh.

### Bộ từ có sẵn
- **Bộ theo sách của bạn:** mỗi Stage đã dựng ở Từ điển Hình ảnh (dữ liệu sách riêng trên máy, `tai-lieu/visual-toeic/`) thành một bộ nhập được, đủ nghĩa, IPA, câu ví dụ, cụm từ; số Stage tăng theo dữ liệu bạn dựng thêm. Không gọi mạng, không đi kèm gói phát hành.
- **Chống trùng:** "carry-on baggage" và "carry on baggage" là một từ (khoá từ `TA.vocab.wordKey`), cả khi nhập bộ, nhập nhiều từ lẫn đếm "x/N đã có".
- **Gỡ bộ này:** gỡ thẻ do bộ tạo mà chưa ôn, chưa sửa (thẻ nhập từ bản này trở đi); thẻ đã ôn, đã sửa, tự thêm được giữ.
- **Nhãn trung thực:** sau khi nhập báo số thẻ có IPA, có ví dụ; lõi từ điển không nạp được thì nói rõ. Nút ở Trang chủ mở thẳng hộp chọn bộ; giọng Úc dùng IPA Anh, Canada và "luân phiên" dùng IPA Mỹ.

## [2.3.0] — 2026-12-11

### Trình cài một tệp cho Windows (`docs/trinh-cai-mot-tep.md`)
- **`Nhip-Setup-<bản>.exe`:** tải một tệp, nhấp đúp, bấm Cài đặt. Không cần giải nén, không cần quyền quản trị; cài vào `%LOCALAPPDATA%\Programs\Nhip` kèm Node.js, tạo lối tắt Start Menu và Desktop, thêm mục **Nhịp TOEIC** vào Cài đặt → Ứng dụng. Bước cuối có ô **Mở Nhịp TOEIC ngay** và ô tuỳ chọn **Cài thêm Nói & Viết**. Gói zip vẫn có cho ai quen cách cũ; hai cách cài vào cùng chỗ, dùng chung dữ liệu học, và cài bằng trình mới lên bản cài zip thì mục Ứng dụng cũ được thay.
- **Cài đè:** trình cài tự tắt Nhịp đang chạy (lưu dữ liệu đàng hoàng) và tiến trình còn sót của đúng bản cài, thay hẳn mã cũ; không bao giờ đụng `du-lieu`, `content\sessions`, `content\_inbox`, `tai-lieu` hay bộ máy Nói & Viết đã cài.
- **Gỡ:** hộp thoại tiếng Việt "Gỡ, giữ dữ liệu học" / "Gỡ sạch (dữ liệu học vào Thùng rác)" / "Huỷ, chưa gỡ gì", có khung "Đang gỡ…" và báo cáo cuối. Còn tệp bị chương trình khác giữ thì báo đúng tệp đó, giữ lối tắt và mục Ứng dụng để gỡ lại.
- **Thùng rác an toàn:** trước khi chuyển dữ liệu học vào Thùng rác, trình gỡ kiểm sức chứa Thùng rác và độ dài đường dẫn. Windows có thể xoá vĩnh viễn thư mục quá lớn mà vẫn báo thành công, nên khi không chắc an toàn, trình gỡ giữ nguyên dữ liệu và báo lại. Sau khi chuyển, nó kiểm mục có thật trong Thùng rác.
- **Dựng và kiểm thử:** `npm run package -- --setup` (Inno Setup 6); `node tools/setup-e2e.mjs` kiểm cài → mở → cài đè khi đang chạy → gỡ khi tệp bị khoá → gỡ lại → cài lại → gỡ sạch; GitHub Actions dựng và kiểm thử trình cài mỗi lần phát hành. Chưa ký số: SmartScreen vẫn cảnh báo (More info → Run anyway); chi phí và lựa chọn ký số ghi trong tài liệu trên.

## [2.2.2] — 2026-12-10

### Chặng v7-0: không mất dữ liệu, nhãn trung thực, chấm đủ quy tắc (`docs/luu-tru/ke-hoach-v7.md` mục 2)
- **Nói & Viết → Thư viện & Thêm đề:** tải video Speaking lên không còn bị huỷ khi đổi tab con hay rời trang (quay lại thấy tiến độ; rời `#/sw` lúc đang tải thì hỏi trước); link YouTube, tên đề, tệp Writing đang chọn còn nguyên sau khi đổi tab; gửi link rồi rời trang vẫn theo dõi được lượt tải; nhập đề Writing xong lúc đã rời trang thì có thông báo kèm nút "Xem & sửa đề".
- **Từ vựng:** "Nhập nhiều từ" hỏi trước khi Esc bỏ chữ đã dán; ô "Ghi chú cho trợ lý" ở Tải lên còn sau khi trang vẽ lại; nút **Tìm ảnh** nằm ngay cạnh "Tra từ điển"; tra từ chưa có ví dụ chuẩn thì nói rõ phạm vi; lỗi mạng khi tìm ảnh, tra trực tuyến báo bằng tiếng Việt kèm gợi ý thử lại.
- **Nhãn trung thực:** "Bộ từ 4800 TOEIC" đổi thành **"Bộ từ gốc TOEIC (400 từ)"**; "4800 Visual TOEIC Words" là sách riêng của người học, xem ở Từ điển Hình ảnh.
- **Chấm bài qua "Sao chép lời nhắn":** công cụ MCP mới `get_grading_guide` trả đúng quy tắc chấm mà đường Claude Code dùng; lời nhắn dán gọi nó đầu tiên, nên Claude Desktop chấm theo đủ quy tắc (trước đây chỉ nhận lược đồ).
- **Chấm lại sau khi dừng giữa chừng** chỉ chấm câu chưa chấm, giữ điểm câu đã chấm; tiến độ không đếm điểm cũ, không in số hai lần.
- **Câu 8 Writing:** hướng dẫn chấm thống nhất bài mẫu đầy đủ khoảng 300 từ (trước đây rubric đòi dàn ý).
- **Từ điển Hình ảnh:** bộ công cụ dựng dữ liệu từng stage từ sách của người học (`tools/visual-dict/`, xem README trong đó); dữ liệu sách vẫn ở `tai-lieu/`, không vào git hay gói phát hành.

## [2.2.1] — 2026-12-10

### Rà soát bảo mật & pentest (`docs/bao-cao-pentest-2026-12-10.md`)
- **Xoá dữ liệu (F-04):** Cài đặt → Dữ liệu → **Xoá dữ liệu…** ở chế độ máy chủ xoá dữ liệu học, tệp đính kèm, ảnh từ vựng trong `du-lieu/`, và hỏi xoá thêm **bài Nói & Viết** (bản ghi âm, bài viết, điểm, đề tự thêm; giữ cấu hình và model) cùng **bản sao lưu trên máy**. Không xoá sao lưu thì Nhịp ghi `nhip-truoc-khi-xoa-….db` ngay trước khi xoá; không ghi được thì không xoá gì. Lời nhắn không còn nói "trình duyệt này" khi dữ liệu ở SQLite.
- **Từ điển Hình ảnh (F-05):** màn chưa nạp sách hiện đủ hướng dẫn thay cho chữ `undefined`; thêm test quét mọi template trong `js/` để lỗi escape cùng loại không quay lại.
- **`npm run check -- --engine` (F-06):** máy cài Nói & Viết bằng `Cai-dat-Noi-Viet.cmd` (không kèm nhóm dev) tự cài pytest, ruff bằng uv (giữ yt-dlp) thay vì báo "No module named pytest".
- **Máy chủ tĩnh `tools/serve.mjs` (F-01):** chỉ phục vụ phần công khai như máy chủ thật, kiểm `Host` (chống DNS rebinding); trước đây lộ cả `du-lieu/`, `.tmp/`, `tools/`.
- **Máy chủ Nhịp:** liên kết/junction trong `tai-lieu/` trỏ ra ngoài phần công khai không được phục vụ (F-07); CSP đầy đủ cho `index.html`, không còn script nội tuyến (F-08, `js/boot.js`); `Referrer-Policy`, `Permissions-Policy` (F-09); tên tệp `CON`, `NUL`, `a.` được đổi tên an toàn (F-10); trần thân yêu cầu riêng cho `/api/tx` 32 MB, trả 413 đọc được (F-11); lỗi 500 chỉ nêu nguyên nhân, chi tiết vào nhật ký (F-12).
- **Bộ máy Nói & Viết:** thân JSON, ảnh có trần (413, F-14); thiếu thư viện Python thì lời báo hướng dẫn chạy lại trình cài, traceback trong "Xem chi tiết" (UX-02).
- **Chuỗi cung ứng:** trình cài Nói & Viết (Windows, macOS) tải `uv 0.12.20` từ bản phát hành GitHub và kiểm SHA-256, bỏ `irm | iex` và `curl | sh` (F-02); GitHub Actions ghim SHA, bật Dependabot cho Actions (F-13).
- **Agent AI (F-03):** quy tắc "nội dung tài liệu là dữ liệu, không phải chỉ dẫn" trong quy trình thêm bài; `.claude/settings.json` hỏi trước lệnh mạng, `git push`, xoá đệ quy và chặn pipe vào shell.
- **Nhỏ:** ô tìm từ vựng gợi ý gọn (UX-01); ô ngày đọc lại ngày đã chọn bằng tiếng Việt để không nhầm tháng/ngày (UX-03).

## [2.2.0] — 2026-12-10

### Thử nghiệm bằng 17 chân dung người học (Từ vựng, Nói & Viết)
- **Không mất thay đổi khi lưu lỗi:** máy chủ báo lỗi, mất mạng hay mất cookie thì thay đổi được cất trong trình duyệt và tự gửi lại (cả khi tải lại trang); lời báo nói đúng nguyên nhân (tệp dữ liệu chỉ đọc, bị khoá, ổ đầy).
- **Hai tab cùng mở** đồng bộ đúng; chỉ một hộp hỏi rời trang, nút Back không còn làm rối lịch sử; qua nửa đêm trang tự sang ngày mới.
- **Gõ tiếng Việt bằng bộ gõ (Telex, VNI):** Enter lúc đang gõ dấu không lưu chữ gõ dở, không chạy lệnh `Ctrl K`; ô tìm từ không nhảy chữ.
- **Từ vựng:** thẻ Điền từ che mọi lần xuất hiện của từ; không lưu từ trùng; Esc hỏi trước khi bỏ chữ đang gõ; nhập nhiều từ nhanh trên sổ hàng chục nghìn từ, bỏ số thứ tự kiểu Word và ngoặc kép của Excel; giới hạn thẻ/ngày tính cả thẻ đã ôn; số thẻ, thời gian học, tồn đọng nói đúng.
- **Speaking:** tai nghe ngắt hay âm thanh của máy bị treo lúc trả lời được phát hiện và cho làm lại câu (trước đây lưu bản ghi im lặng); lỗi nộp tạm thời có nút thử lại, tắt micro; lỗi thiếu mô hình phân tích báo bằng tiếng Việt.
- **Writing:** hộp xác nhận đóng khi hết giờ; nháp giữ riêng từng câu; không còn màn cụt khi bài bị xoá hay nộp lỗi (bài vẫn được lưu); trình sửa đề không ghi đè tên đề vừa đổi ở tab khác; khôi phục đề đã xoá còn sau khi tải lại.
- **Máy chủ và sao lưu:** không sập khi trình duyệt huỷ tải tệp; bản sao lưu trước khi nhập không bị ghi đè; sao lưu hằng ngày lỗi được báo; Cài đặt nói rõ bản sao lưu JSON không gồm bài Nói & Viết, bản ghi âm, tệp đính kèm; đường dẫn dán kèm ngoặc kép được nhận.

### Rà soát ổn định & dọn mã (2026-12-10)
- **Không mất dữ liệu khi sao lưu, nhập:** bản sao lưu ghi qua tệp tạm (ổ đầy thì bản cũ còn nguyên); "Nhập sao lưu" không chạy khi chưa sao lưu được dữ liệu hiện có.
- **Không mất bản ghi Speaking:** còn câu chưa tải lên được thì Nhịp vẫn hỏi trước khi rời trang hay đóng tab.
- **Micro không còn sáng mãi** khi rời trang lúc trình duyệt đang hỏi quyền mic (đọc theo trong chép chính tả, kiểm tra mic Speaking) hay khi bấm đúp.
- **Không còn treo:** đề Speaking video hỏng thì báo lỗi thay vì đứng ở "Xem đề"; tắt Nhịp không còn kẹt vì một kết nối dở (Ctrl+C lần hai tắt ngay); bộ máy Nói & Viết không trả lời 30 phút thì báo 504.
- **Bộ máy Nói & Viết:** không bị tắt giữa lúc tải video YouTube hay tách đề; xoá bài lỗi (tệp đang mở) thì báo và giữ nguyên bài thay vì mất bài còn sót tệp; huỷ nhập đề luôn huỷ thật; tệp mốc thời gian ghi nguyên tử.
- **Máy chủ:** sao lưu đồng bộ lỗi chờ 1 giờ mới thử lại; tệp tên `_meta.json` gửi vào hộp thư không bị ghi đè; lỗi chính tả (PowerShell) không làm sập máy chủ; MCP `nhip` không treo với yêu cầu thiếu tham số.
- **Mã:** gỡ mã chết đã xác minh (Python, JS, công cụ, CSS); `npm run check` chạy thêm `ruff check` + `ruff format --check` cho `engine/`.

### Từ điển Hình ảnh 4800 TOEIC (v6, Stage 01)
- **Trang mới `#/visual-dict`**: đọc sách tranh từ vựng cỡ lớn (phóng to bằng phím `Z`), chuyển **Bản Việt hoá / Bản gốc**, **Tấm lọc đỏ** che nghĩa để tự kiểm tra (phím `H`), bấm vào từ để nghe, xem tranh cắt, câu ví dụ TOEIC kèm dịch, thêm một chạm vào thẻ ôn. Tranh cắt hiện ở chi tiết từ, khi tra từ điển và **chỉ ở mặt sau thẻ ôn**.
- Sách lấy từ bản PDF của chính người học, xử lý trên máy, nằm trong `tai-lieu/` (không vào git, không vào gói cài).
- **Tìm ảnh khớp nghĩa** cho từ tự thêm: bỏ qua từ trừu tượng, từ chức năng; đối chiếu khái niệm Anh–Việt trên Wikidata; xoá EXIF/GPS trước khi lưu.
- **Câu ví dụ từ điển tốt hơn**: câu hoàn chỉnh, giàu ngữ cảnh lên đầu; mảnh câu cụt, văn cổ xuống cuối.

### Từ điển học tập TOEIC (v6, bước 1)
- **Định nghĩa có cấu trúc** cho 100 từ TSL đầu tiên (205 ví dụ song ngữ biên soạn mới): từ loại, lĩnh vực, nghĩa Việt, giải thích một câu, ví dụ ngay dưới nghĩa, nút **Ẩn ví dụ**, **Dùng nghĩa & VD** điền một chạm, **Cụm từ & cấu trúc TOEIC**, **Lưu ý sử dụng**; tra được cả dạng biến đổi (`reimbursed → reimburse`); chạy offline, kể cả `file://`.
- **"Từ chính bài học của bạn"**: trích câu nguyên văn có từ đó trong buổi học, bài tập, bài chép chính tả của bạn.
- Dải **Tra thêm** mở Cambridge Anh–Việt, Oxford Learner's, YouGlish ở tab mới (ẩn khi Thi thật và khi in).
- Lõi từ điển offline có đủ TSL, BSL, NGSL, NAWL (11.990 từ gốc); sửa trình đọc Wiktionary khôi phục nghĩa tiếng Việt cho khoảng 40% từ TOEIC trước đây bị trống.

### Giao diện máy tính mượt, ổn định hơn (audit UX)
- Chuyển động ngắn hơn (≤ 300 ms), không còn `transition: all` hay đóng panel kiểu `ease-in`; không giật ngang khi mở panel, không nhảy bố cục khi nạp dữ liệu.
- Phòng luyện Nói & Viết và Thi thật **tĩnh hoàn toàn**: tắt tra nhanh Merriam-Webster, bôi đen tạo thẻ và bảng lệnh `Ctrl K` trong lúc thi.
- Hiệu ứng rê chuột chỉ trên máy có chuột; vùng bấm ≥ 24 px; chữ dài không còn tràn khung; đồng hồ cảnh báo chế độ tối đủ tương phản; `Ctrl K` bấm lần hai để đóng.
- Sửa lỗi: tab CSV không ẩn ô dán danh sách, kéo thả CSV không phản hồi, âm thanh nhúng làm tràn trang, tìm Ghi chú không bảo vệ bài đang viết dở.

### Sửa lỗi Nói & Viết (audit 2026-12-08)
- **Bấm đúp "Bắt đầu" không còn tạo hai lượt làm** ở phòng luyện Writing và Speaking.
- **Tải bản ghi Speaking lỗi không còn mất bài:** màn lỗi có nút **Thử tải lại** gửi lại đúng các bản ghi còn trong trang (tắt micro trong lúc chờ) và nói rõ đừng đóng trang.
- **Câu phân tích hỏng không còn làm bài kẹt "Đang phân tích" mãi:** bộ máy trả số câu hỏng (`failed_count`), bài hiện "Lỗi phân tích" (có nút Phân tích lại), bộ lọc Bài đã làm có mục này, danh sách ngừng làm mới vô hạn.
- **Trang xem lại không còn xoá lượt chấm tự động đang chạy:** khối chấm điểm chỉ dựng một lần; tick tự rà, bấm Kiểm tra lại điểm hay phân tích xong chỉ cập nhật dòng tiêu đề, thông báo lỗi của lượt chấm vẫn còn.
- **Làm mới tự động không dừng hẳn sau một lần lỗi thoáng qua** (bộ máy khởi động lại): trang xem lại thử lại sau 8 giây; danh sách giữ nguyên thay vì hiện lỗi.
- **Lịch sử hiện đủ mọi lượt làm** (trước chỉ 50 lượt mới nhất mỗi loại, lượt cũ không xem, không xoá được).
- **Lời nhận xét của bộ chấm không còn ".."**; trích dẫn có dấu hai chấm trước lời giải thích.
- **Câu hướng dẫn cũ "Mở bằng Nhip.cmd", "cửa sổ Nhip.cmd"** (sai trên macOS, không còn cửa sổ từ bản 2.1.0) đổi thành mở bằng biểu tượng **Nhịp TOEIC**, trên mọi trang.

### Chấm điểm
- **Phân vân giữa hai mức điểm liền kề thì chọn mức thấp hơn** (người học chọn, giống skill `toeic-coach`), ghi trong phần giới hạn điều gì sẽ đưa lên mức cao hơn. Prompt chấm Writing có thêm mục quy tắc ưu tiên hơn skill như Speaking.
- **Ước tính 0–200 giữ công thức cũ, nhãn và chú thích dẫn nguồn ETS** (*Score User Guide* 2025): ETS quy đổi có trọng số, câu khó tính nhiều hơn, không công bố bảng quy đổi; sai số chuẩn khoảng 11 điểm (Speaking), 15 điểm (Writing).

### Speaking: sửa lỗi P6.2 (kế hoạch P6)
- **Ghi âm lại một câu khi bản cũ đang phân tích:** bản ghi mới được phân tích lại ngay sau đó; kết quả của bản cũ không còn bị gắn vào bản ghi mới.
- **Bản ghi lại không có đoạn đuôi:** đoạn đuôi của lần ghi trước bị xoá, không còn báo "quá giờ" sai.
- **Trang đánh mốc kiểm như bộ máy:** đoạn đề chồng sang câu trước, đoạn đề chứa "Trả lời mẫu"/"Giáo viên chữa" của câu khác, mốc Chuẩn bị ngoài đoạn đề cuối, mốc Đọc tài liệu sai chỗ đều được báo ngay là lỗi cần sửa (trước đây bấm Lưu mới thấy lỗi 422).
- **Luyện lẻ câu 9–10 bằng video:** làm lại câu không phải chờ lại 45 giây đọc tài liệu; khi video câu 9 phát tiếp, nhãn pha đổi thành "Xem đề".
- **Khung "Đang chuẩn bị tách đề…"** không còn hiện khi chưa tách.
- **Danh sách "Cần sửa trước khi lưu"** ghi "và N mục khác" khi dài hơn 8 mục.

### Speaking: độ trôi chảy (P6.4 bước 1)
- **Số đo mới:** ngắt nghỉ trên 100 từ và trên phút, từ đệm trên phút, tỉ lệ thời gian phát âm, số lần ngắt cuối mệnh đề, chuỗi nói liền dài nhất. Hai khoảng lặng bị tiếng thở chia đôi ở cùng một chỗ giờ tính là một lần ngắt, đủ thời lượng (trước đây mất một nửa).
- **Mức tham chiếu có nguồn** trong định nghĩa số đo gửi cho bộ chấm (người học B2 khoảng 118 từ/phút và 14 lần ngắt/100 từ, C1 khoảng 142 và 11; tóm tắt thứ cấp của Huang & Gráf), ghi rõ không phải ngưỡng ETS; prompt dặn số đo trôi chảy không tự quyết điểm.
- **Trang xem lại** có khối "Độ trôi chảy (tham khảo)": Tốc độ nói, Ngắt nghỉ (kèm số lần giữa câu), Từ đệm (ước tính tối thiểu), Chuỗi nói liền dài nhất, mỗi dòng kèm mức tham chiếu; ẩn khi bài dưới 10 từ.

### Speaking: kiểm thử đa góc nhìn (P6)
- **Kiểm tra micro đo mức tiếng khi bạn nói thử:** micro không thu được tiếng nào (tắt tiếng, chọn nhầm thiết bị) thì báo "Mic không nghe thấy tiếng" kèm cách xử lý, thay vì báo "Mic đã sẵn sàng".
- **Kiểm xong micro tắt**, chỉ bật lại khi tới lượt trả lời (trước đây micro vẫn mở và đầu trang ghi "Đang thu âm" trên màn chọn câu).
- **Lời báo lỗi micro theo máy:** macOS chỉ tới Cài đặt hệ thống → Âm thanh → Đầu vào, Quyền riêng tư & Bảo mật → Micrô (không còn ghi "Windows"); Windows chỉ thêm chỗ bật quyền Micrô của máy.
- **Lời báo không lẫn tiếng Anh:** "Không tìm thấy bài làm (có thể đã bị xoá)" thay cho "Không tìm thấy session", "Chưa có kết quả phân tích của câu này" thay cho "Chưa có evidence"; trang đề không tải được không còn ghi "Đang tải đề…".

### Speaking: thêm đề từ link YouTube (P6.1)
- **Dán link YouTube của một video đề** ở thẻ "Thêm đề video Speaking": chọn Nhanh (360p) hoặc Rõ chữ (tới 1080p), thanh tiến độ theo MB, nút Huỷ; tải xong tự đánh mốc từ tiếng bíp như tệp video. Link playlist, kênh bị từ chối; rời trang rồi quay lại vẫn theo dõi tiếp; bộ máy khởi động lại giữa chừng thì báo rõ để tải lại.
- **Video quá dài hoặc đang phát trực tiếp bị từ chối trước khi tải** (theo thông tin của YouTube), không phải tải hết rồi mới báo.
- **Nút Cài/Cập nhật trình tải YouTube:** máy chủ Nhịp dừng bộ máy, cài hoặc nâng `yt-dlp`, `yt-dlp-ejs` bằng `uv`, rồi khởi động lại; hiện khi chưa cài hoặc khi lỗi tải cần bản mới.
- **Trình cài Nói & Viết cài sẵn phần YouTube** (`yt-dlp`, `deno` chạy JavaScript của YouTube; khoảng 60 MB). Không còn tuỳ chọn đọc cookie trình duyệt; lỗi tải có lời khuyên tiếng Việt theo loại (cần đăng nhập, chặn theo vùng, video không còn, giới hạn tốc độ, cần cập nhật). `yt-dlp` khoá ở bản 2026.12.6.
- **Lời báo lỗi đúng hơn:** video riêng tư không còn bị báo nhầm là "YouTube yêu cầu xác nhận không phải bot" (đợi không giúp gì); lỗi 503 của bộ máy kèm lời báo (vd. chưa cài trình tải YouTube) hiện đúng lời đó thay vì "Bộ máy Nói & Viết chưa sẵn sàng".
- **Luật mới (người học duyệt 2026-12-08):** chỉ trang Thêm đề Speaking tải video YouTube, và chỉ khi người học tự dán link; agent không tự tải; chép chính tả vẫn chỉ nhúng.

### Speaking: bài mẫu vừa giờ, nói tự nhiên (P6.3)
- **Bài mẫu vừa thời gian nói thật:** bộ chấm viết bài mẫu theo hạn mức (15 giây: 25–30 từ, tối đa 35; 30 giây: 50–60, tối đa 68; 60 giây: 105–120, tối đa 135; khoảng 118 từ/phút của người học B2). Bộ máy đếm từ và từ chối bài mẫu dài quá, kèm lời dặn rút gọn; bài mẫu ngắn quá thì báo lại cho bộ chấm (không chặn lưu). Rubric bỏ hạn mức cũ (60–80 từ cho 30 giây, 30–40 cho 15 giây, 110–140 cho 60 giây).
- **Giọng nói, không phải văn viết:** câu ngắn theo cụm ý, dạng rút gọn (it's, I'd), tối đa một từ mở đầu kiểu "Well,"; giữ ít nhất hai ý của chính người học. Nhận xét bắt đầu bằng lỗi mất điểm nhiều nhất, phần "Cách sửa" gợi ý để tự sửa trước rồi mới đưa câu đúng; phần độ trôi chảy nêu số từ đã nói và số giây đã dùng.
- **Cụm diễn đạt thay thế** (`alternative_phrases`, tối đa 3): lấy đúng câu của bạn, đưa cách nói tự nhiên hơn kèm giải thích tiếng Việt. Trường tuỳ chọn; bài chấm cũ vẫn đọc được.
- **Trang xem lại:** bài mẫu ghi "khoảng N từ, nói trong khoảng X giây", có nút **Nghe bài mẫu** và **Nghe chậm** (giọng máy) để nói theo; danh sách **Cách nói tự nhiên hơn**, mỗi câu có nút nghe.
- **Hướng dẫn trong phòng luyện:** bài mẫu Câu 3–11 viết lại cho vừa giờ và đúng giọng nói (Câu 11: 115 từ, không còn khuôn "In my opinion… First of all… For these reasons…"); khuôn cụm từ thành gợi ý để chọn, kèm lưu ý đừng dùng hết trong một bài; bỏ chữ "chuẩn ETS" ở khung trả lời.

### Sửa lỗi
- **Chữ ảo trong khoảng im lặng làm sai số đo trôi chảy:** Whisper đôi khi ghi "You" trong lúc im lặng cuối bài; khoảng nói bị kéo tới cuối giờ và tốc độ nói giảm một nửa (một bài Câu 11 thật: 73 thay vì 156 từ/phút). Nay tối đa 2 từ ở đầu hoặc cuối nằm ngoài vùng có tiếng nói bị loại khỏi mọi số đo (vẫn giữ trong bản chép lời, ghi trong `stray_words_excluded`).

## [2.1.0] — 2026-12-08

### Cài, mở, gỡ đơn giản (Windows và macOS)
- **Bấm biểu tượng là mở, không chạy mãi:** lối tắt và ứng dụng "Nhịp TOEIC" chạy `tools/launch.mjs`: Nhịp đang chạy thì chỉ mở trình duyệt; chưa chạy thì chạy máy chủ ẩn (không còn cửa sổ đen phải giữ) rồi mở trình duyệt. Máy chủ mở theo cách này (`--tu-tat`) tự tắt khoảng 2 phút sau khi đóng mọi trang Nhịp, và chờ nếu bộ máy Nói & Viết đang phân tích, chấm bài (`/api/health` của bộ máy có thêm `busy`). Cổng 5180 bận thì dùng cổng trống tiếp theo.
- **Cài ít thao tác:** `Cai-dat-Nhip.cmd` xong thì tự đóng và mở Nhịp (không còn "bấm phím bất kỳ"); gói không kèm Node.js thì tự tải Node.js 24 LTS từ nodejs.org, kiểm SHA-256 (`tools/tai-node.ps1`); chạy thẳng trong tệp zip thì chỉ cách giải nén. Cập nhật khi Nhịp đang mở: trình cài tự tắt Nhịp (`POST /api/shutdown`, qua đủ kiểm tra cookie, X-Nhip, Origin) rồi cập nhật.
- **macOS (mới):** gói `Nhip-…-macos.zip`; `bash Cai-dat-Nhip.command` tự tải Node.js (đúng chip Apple Silicon/Intel, kiểm SHA-256), cài vào `~/Nhip`, tạo ứng dụng "Nhịp TOEIC" và "Gỡ cài đặt Nhịp TOEIC" trong `~/Applications` (biểu tượng `.icns` dựng từ `assets/nhip.ico`); `Cai-dat-Noi-Viet.command` cài Nói & Viết.
- **Gỡ như mọi ứng dụng, chính xác với dữ liệu học:** Windows có mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng (một khoá HKCU của riêng người dùng); hộp thoại hỏi "Gỡ, giữ dữ liệu học" (mặc định), "Gỡ sạch" (dữ liệu học vào Thùng rác thành một mục "Dữ liệu học Nhịp <ngày giờ>", khôi phục được; không chuyển được thì giữ nguyên, không xoá gì) hoặc "Huỷ". Trình gỡ tự tắt Nhịp đang chạy, chỉ xoá trong thư mục cài (dấu nhận bản cài `.nhip-cai-dat.json`), từ chối thư mục hệ thống, thư mục nhà, kho mã nguồn; chỉ gỡ đúng lối tắt, ứng dụng, mục Ứng dụng của Nhịp. Trình cài từ chối cài vào thư mục đang có tệp khác.

### Sửa lỗi
- **Gói cài có thể mang trạng thái riêng của công cụ AI trên máy đóng gói:** `tools/package.mjs` lấy cả thư mục `.claude/`, nên `npm run package` trên máy cá nhân kéo theo tệp riêng (autoharness: khoá, hàng đợi, ý định; skill tự học). Nay chỉ lấy phần dùng chung có trong git (`.claude/settings.json`, skill `them-bai-hoc`). Bản phát hành dựng trên CI từ git nên không bị ảnh hưởng.
- **Gỡ cài đặt sót bộ máy Nói & Viết trên macOS, Linux:** `tools/install.mjs --uninstall` bỏ qua liên kết tượng trưng của `engine/.venv` (`bin/python`, `lib64`), nên gỡ xong vẫn còn `engine/.venv` và thư mục cài, kể cả với `--xoa-du-lieu`. Nay gỡ cả liên kết (chỉ xoá liên kết, không đụng tệp nó trỏ tới). Windows không bị (venv Windows không dùng liên kết).
- **Liên kết "Releases" trỏ sai kho:** `README.md` và `huong-dan.html` mở trang Releases của kho khác; nay trỏ `github.com/lehuymanh/TOEIC_GRADER/releases`, nơi có gói cài.
- **Phát hành từ trang Releases:** tạo bản phát hành trên GitHub (tag mới khi Publish) thì workflow đóng gói gắn hai gói vào bản đó (`gh release upload --clobber`) thay vì báo lỗi vì bản đã có.

### Kiểm thử
- **Kiểm thử cài đặt từ đầu đến cuối (`tools/install-e2e.mjs`):** đóng gói → giải nén bằng công cụ của hệ điều hành → cài (kèm chuyển dữ liệu TOEIC Grader cũ) → lối tắt → mở Nhịp → kiểm thử tính năng qua trình duyệt → tắt, mở lại → cài Nói & Viết → cài đè khi đang mở → cập nhật giữ dữ liệu → gỡ giữ dữ liệu → cài lại → gỡ sạch. Chế độ mặc định an toàn trên máy thật; `--ci` làm đúng như người dùng (Cai-dat-Nhip.cmd, lối tắt, Go-cai-dat-Nhip.cmd).
- **Kiểm thử tính năng qua trình duyệt (`tools/features-e2e.py`):** quét mọi trang (sáng/tối × 1366/375 px) và chạy các luồng chính bằng thao tác thật: hồ sơ, giao diện, xuất sao lưu, làm bài, sổ lỗi sai, ôn thẻ, thêm từ, ghi chú, thi thử, chép chính tả, Nói & Viết, dữ liệu còn sau khi tải lại và khởi động lại.
- **Workflow `Kiểm thử cài đặt`** (`.github/workflows/kiem-thu-cai-dat.yml`): chạy trên máy Windows và macOS của GitHub Actions khi PR đổi phần cài đặt, hoặc chạy tay.

## [2.0.0] — 2026-12-08

Bản phát hành hợp nhất đầy đủ 4 kỹ năng TOEIC (**Listening · Reading · Speaking · Writing**) cùng vòng tự học hằng ngày và bộ cài Windows hoàn chỉnh.

### Gộp Nói & Viết (`#/sw`) và Tự học không cần AI
- **Thư viện, luyện thi & chấm điểm Speaking/Writing (`#/sw`):** máy chủ cục bộ (`Nhip.cmd` / `tools/server.mjs`) chạy ngầm bộ máy Python (`engine/`) qua `/api/sw/*` với bảo mật `Host`, `Origin` và khoá `X-Engine-Key`. Hỗ trợ tải đề video, tải & sửa đề Writing 8 phần (`Q1–Q8`), phòng luyện Speaking (`Q1–Q11`, thu âm `AudioWorklet` 16 kHz WAV, phát video theo mốc) và Writing (đồng hồ theo part, đếm từ, lưu nháp an toàn), xem lịch sử lượt làm và điểm từng tiêu chí rubric ETS qua MCP `toeic-speaking`.
- **Chế độ tự học Nói & Viết không cần chờ AI (`?self=1`):** kho khung trả lời, cụm từ ăn điểm, bài mẫu đối chiếu và bảng tự rà 8 rubric ETS lưu vào SQLite (`0008_self_check.sql`), kèm nút luyện lại ngay câu chưa tốt.
- **Đánh mốc video trực quan (`#/sw/marker/:id`):** tự căn và chỉnh mốc thời gian cho từng câu hỏi của đề video Speaking ngay theo thanh phát video trong Nhịp.

### Nâng cấp vòng tự học hằng ngày (Listening · Reading · Từ vựng)
- **Mistake Drill (`#/mistakes`):** phiên ôn xoáy 5–10 câu sai theo bộ lọc, hỗ trợ cả câu trắc nghiệm và câu tự nhớ; tự động đánh dấu "Đã vững" khi trả lời đúng ở **2 ngày khác nhau** (`drillStreak >= 2`).
- **10 Stage `4800 Visual TOEIC` offline & Nhập CSV/TSV/Anki (`#/vocab`):** 400 từ trọng tâm chia 10 Stage nạp hoàn toàn offline và tự làm giàu từ lõi từ điển `data/tu-dien-loi.js`; trình nhập bảng có màn xem trước cột, đổi ánh xạ cột và bảo vệ tiến độ FSRS-6.
- **Bôi đen tạo thẻ (`TA.selCard`) & Ghi chú 1 dòng:** hoạt động đồng bộ trên màn xem lại bài tập, đề thi thử (`?view=review`), chép chính tả và bài mẫu Nói & Viết (tắt hoàn toàn trong chế độ Thi thật); ghi chú 1 dòng gắn trực tiếp vào `#/notes`.
- **Audio Loop A–B (`0,75× · 1× · 1,15×`):** đặt điểm lặp A–B và chỉnh tốc độ phát (giữ nguyên độ cao giọng) ở chép chính tả, bài tập nghe và màn xem lại đề thi thử (tắt hoàn toàn trong phòng thi thật).

### Bức tranh 4 kỹ năng, ROI Coach & An toàn dữ liệu
- **Tiến độ 4 kỹ năng & ROI Coach (`#/progress`, `#/`):** tổng hợp ước tính Listening (`/495`), Reading (`/495`), Speaking (`/200`), Writing (`/200`), gợi ý 1–2 việc có hiệu quả tăng điểm cao nhất hôm nay, và bổ sung dữ liệu Nói & Viết vào `nhip_learner_insights`.
- **Từ vựng Thụ động → Chủ động (Passive → Active):** kéo 2–3 từ đang học từ FSRS sang góc phòng luyện Nói & Viết, tự đối chiếu khi nộp bài.
- **Tổng kết tuần cục bộ (Weekly Digest):** tóm tắt 7 ngày học tập 100% trên máy kèm nút sao chép nhanh.
- **Sao lưu vào thư mục đồng bộ đám mây trên máy:** tuỳ chọn lưu bản sao dự phòng tự động hoặc 1 chạm vào thư mục cục bộ (như thư mục OneDrive, Google Drive trên máy) mà ứng dụng vẫn không tự kết nối mạng.

### Thu gọn bộ máy, chuyển dữ liệu cũ & đóng gói Windows
- **Bộ máy `engine/` thuần JSON API + MCP:** gỡ bỏ toàn bộ 44 tệp giao diện web tĩnh cũ của TOEIC Grader (`web/static`), bỏ thư mục skill trùng lặp; `toeic-app serve` chỉ phục vụ JSON API cục bộ vì mọi màn hình đã nằm tại `#/sw`.
- **Tự động chuyển dữ liệu TOEIC Grader cũ:** khi chạy `Cai-dat-Nhip.cmd` (`tools/install.mjs`), trình cài tự kiểm tra `%LOCALAPPDATA%\toeic-grader\toeic.sqlite3` và sao chép một chiều sang `du-lieu\noi-viet\` nếu chưa có dữ liệu đích (giữ nguyên bản gốc).
- **Bộ cài Windows một chạm:** đóng gói zip tái lập kèm `Cai-dat-Nhip.cmd`, `Go-cai-dat-Nhip.cmd` và `Cai-dat-Noi-Viet.cmd` (tự cài `uv` & Python 3.12).

## [2.0.0-beta.1] — 2026-12-06

- Mốc tiền phát hành đầu tiên hợp nhất bộ máy Nói & Viết (`engine/`), khung trang `#/sw`, máy chủ `tools/server.mjs` và gói cài Windows `Cai-dat-Nhip.cmd` / `Cai-dat-Noi-Viet.cmd`.

## [1.x] — Nền tảng sổ học TOEIC offline-first

- Sổ học cá nhân chạy trực tiếp từ `index.html` (`file://`) hoặc `Nhip.cmd` (SQLite): lịch buổi học, ghi chú Cornell, thẻ từ vựng FSRS-6, lõi từ điển offline 11.420 từ, bài tập Part 1–7, nghe chép chính tả (audio/video/YouTube), phòng thi thử 100/200 câu, sổ lỗi sai và máy chủ MCP `nhip`.
