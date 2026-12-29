# Báo cáo QA theo vai (Persona) — Học nhiều việc & Mạng chập chờn

- **Sản phẩm:** Nhịp (sổ học TOEIC, web tĩnh offline-first), bản `2.13.0` (worktree từ commit `8aeb22e`).
- **Ngày kiểm thử:** 29/12/2026.
- **Môi trường:** Chromium thật (`chromium-1255`, headless) qua Playwright (Node v26.14.0), máy chủ cục bộ thật `tools/server.mjs --port 5251..5259 --data .tmp/qa-g/du-lieu-*` với cấu hình người dùng giả `.tmp/qa-g/nguoi-dung-gia`.
- **Phạm vi:** Đóng vai người học mở 3–5 thẻ cùng lúc trên Wi-Fi ký túc xá yếu, nhảy qua nhảy lại, làm dở rồi bỏ đó, tra từ giữa chừng, để máy ngủ rồi mở lại, không bao giờ bấm Lưu. **Chỉ tìm lỗi, không sửa mã.**
- **Chuẩn đối chiếu:** `AGENTS.md`, `docs/thu-nghiem/2026-12-29-qa/B-persona.md` (các lỗi đã biết B-01..B-17).

---

## 1. Kết luận (5 dòng)

1. **Chưa an toàn cho người học hay mở nhiều thẻ cùng lúc:** phát hiện **1 lỗi P0**, **2 lỗi P1**, **6 lỗi P2**, **4 lỗi P3** (tổng **13 mục**; trong đó tái hiện thêm **B-09, B-17** từ báo cáo B).
2. **Lỗi nghiêm trọng nhất (G-01, P0):** mỗi thẻ mở riêng một kết nối SSE `/api/events`, nên mở đến **thẻ thứ 6** sẽ làm cạn giới hạn 6 kết nối HTTP/1.1 của trình duyệt và **đóng băng toàn bộ ứng dụng ở mọi thẻ**, kể cả `/api/health` và lưu dữ liệu.
3. **Điểm mất bài âm thầm (G-02, P1 & G-03, P1):** hai thẻ làm chung một bài quiz thì thẻ lưu sau **ghi đè mất đáp án câu khác của thẻ trước** mà không báo; còn thao tác chưa lưu của thẻ đã đóng nằm trong `outbox` **không tự gửi lên máy chủ** khi thẻ còn mở kết nối lại cho tới khi người học bấm `F5` hoặc mở thẻ mới.
4. **Nền tảng đồng bộ & bảo vệ xung đột ở những phần còn lại làm rất tốt:** buổi tối 35 lần đổi giữa 5 thẻ không mất/lệch bất kỳ từ, lượt ôn hay câu chép chính tả nào (`storeDiffs: []`, `uiDiffs: []`); sửa trùng **từ vựng**, **ghi chép**, **cài đặt**, **sơ đồ** (khi chưa sửa dở) và **phòng thi** đều cập nhật và báo xung đột rõ ràng; nhãn trạng thái đồng bộ khi rớt máy chủ nói thật 100%; nhảy 3 giờ qua nửa đêm tự nộp đề và sang ngày mới chuẩn.
5. **Nên sửa theo thứ tự:** **G-01** (chia sẻ 1 SSE bằng `BroadcastChannel` / `SharedWorker`) → **G-02** (trộn `answers` hoặc báo xung đột `quizRun`) → **G-03** (quét lại hộp thư đi của thẻ khác khi thẻ đang mở kết nối lại) → **G-05** (nhắc đề đang thi dở và quiz dở trên Hôm nay) → **G-06 / G-07 / G-09**.

---

## 2. Nhật ký buổi tối theo lời persona

Tối nay Wi-Fi ký túc xá chập chờn nên tôi mở sẵn 5 thẻ Nhịp: một thẻ Từ vựng để thêm từ mới, một thẻ Ôn tập, một thẻ làm Part 5, một thẻ chép chính tả, và một thẻ Ghi chép nhật ký. Tôi cứ nhảy qua nhảy lại giữa 5 thẻ, mỗi lần làm một chút (thêm 7 từ, ôn 7 thẻ, trả lời 7 câu Part 5, gõ 7 câu chép chính tả, ghi nối 7 dòng nhật ký) mà không bao giờ nhớ bấm nút Lưu. Lúc quay lại, cả 7 từ, 7 lượt ôn và 7 câu chép chính tả đều còn nguyên và số liệu ở Hôm nay, Tiến độ, Từ vựng, Lịch giống hệt nhau ở mọi thẻ — rất yên tâm. Riêng nhật ký thì tôi thấy chữ vẫn chỉ nằm đó chưa vào sổ; lúc tôi bấm mở thêm thẻ thứ 6 để tra thêm buổi cũ thì cả 6 thẻ đơ luôn, không tải được nữa, phải tắt bớt mới chạy lại.

Sau đó tôi thử làm cùng một bài Part 5 ở hai thẻ khác nhau: thẻ bên trái làm câu 1, thẻ bên phải nhảy sang câu 2 rồi kiểm tra. Tôi tưởng cả hai câu đều đã được lưu, nào ngờ kiểm tra lại thì câu 1 biến mất không một lời báo. Còn ở một lần khác, tôi đang thi dở đề Reading 15 câu thì quay về Hôm nay, nhưng Hôm nay chỉ hiện *"3 bài tập chưa làm — Vào phòng thi"*, không hề nhắc rằng đồng hồ thi của tôi vẫn đang đếm ngược. Đến khi tôi lỡ gõ dở câu chép chính tả và dán danh sách từ CSV rồi nhảy sang trang khác, chữ bay sạch mà chẳng hỏi gì.

Giữa tối máy chủ Nhịp bị tắt, góc phải báo đúng *"Chưa lưu, đang thử lại"*. Tôi thêm 20 từ và ghi chú ở 3 thẻ rồi đóng luôn thẻ ghi chú. Khi mở lại máy chủ, 14 từ ở 2 thẻ còn mở tự bay về đủ, nhưng 6 ghi chú của thẻ đã đóng phải đợi tôi bấm `F5` mới thấy xuất hiện. Khi tra từ trực tuyến lúc mạng yếu, nút đổi thành *"Đang tra…"* nhưng không có nút Huỷ hay Thử lại — may mà vẫn gõ nghĩa tay được bình thường. Cuối buổi tôi để máy ngủ 3 tiếng qua nửa đêm: đề thi tự nộp khi hết giờ, thẻ đến hạn và ngày học sáng hôm sau tự nhảy đúng sang ngày mới.

---

## 3. Bảng độ phủ theo 8 mục

| # | Mục kiểm thử | Kết quả | Chi tiết đo thực tế |
| --- | --- | --- | --- |
| 1 | **Buổi tối 5 thẻ (đổi 35 lần)** | **Lỗi** | 7/7 từ (`eveningword1..7`), 7/7 lượt ôn (`reviewLog: 88→95`, `todayDaily: {rv:7,ag:1,nw:1}`), 7/7 câu Part 5, 7/7 câu chép chính tả (`dictProgressKeys: 7`), `storeDiffs: []`, `uiDiffs: []`. **Lỗi:** Ghi chép không tự lưu (`noteBodyLines: 1/8`, **G-04**); mở đến thẻ thứ 6 treo toàn bộ app (**G-01**). |
| 2 | **Cùng sửa một thứ ở 2 thẻ** | **Lỗi** | **Từ vựng** (hộp xung đột rõ, **Đạt**), **Ghi chép** (hộp xung đột giữ bản riêng, **Đạt**), **Lượt thi** (thẻ B tự cập nhật `"Đang thi dở"`, **Đạt**), **Sơ đồ** (khi chưa sửa dở tự đồng bộ cả preview lẫn textarea, **Đạt**), **Cài đặt** (tự đồng bộ ô nhập khi thẻ khác lưu; cùng 1 trường thì sau thắng trước, **G-11**). **Bài tập quiz:** mất âm thầm đáp án `q1` khi thẻ 2 làm `q2` (**G-02**). |
| 3 | **Dở dang & quay lại** | **Lỗi** | **Thẻ ôn** lưu đủ thẻ đã chấm (mất khung lượt dở khi F5 — đã ghi ở B-10), **Quiz** có `quizRun` & hộp hỏi khi rời (**Đạt**), **Đề thi** có `examRun` & 3 nút Tiếp tục/Nộp/Bỏ (**Đạt**). **Lỗi:** Hôm nay ẩn dòng `"Đề đang thi dở"` và không nhắc `quizRun` (**G-05**); Ghi chép không tự lưu (**G-04**); Chép chính tả, form thêm từ, nhập CSV mất chữ đang gõ không cảnh báo (**G-06**). |
| 4 | **Mạng Internet yếu/mất (route giả)** | **Lỗi** | Tra từ điển lõi offline mượt; `Tra trực tuyến` báo lỗi dễ hiểu khi mất mạng và không chặn gõ nghĩa (`blockedTyping: false`); YouTube có consent gate (`iframeCount: 0`); Từ điển Hình ảnh 0 ảnh ngoài. **Lỗi:** Tra trực tuyến thiếu nút Huỷ/Thử lại khi chờ mạng yếu (**G-07**); `#/sw` lộ `%LOCALAPPDATA%\Programs\Nhip`, `#/visual-dict` lặp mô tả gắn cứng (**G-12**). |
| 5 | **Nhịp chậm / rớt giữa lúc làm (20 thay đổi, 3 thẻ)** | **Lỗi** | Mạng chậm 800 ms / 30 KB/s: lưu 1 từ mất **1.256 ms**, nhãn hiện `"Đang lưu…"` (**Đạt**). Khi tắt máy chủ: nhãn báo đúng `"Đang kết nối lại…"` → `"Chưa lưu, đang thử lại"`. Bật lại: 14 từ ở 2 thẻ đang mở tự về đủ (0 trùng), 6 ghi chú ở thẻ đã đóng về đủ **sau khi F5** (0 trùng). **Lỗi:** Outbox thẻ đã đóng **không tự gửi** khi thẻ đang mở kết nối lại (**G-03**). |
| 6 | **Âm thanh, đồng hồ ẩn, phím tắt trong ô gõ, xoá từ thẻ khác** | **Lỗi** | Phím tắt `g d r s 1 2 ? /` trong ô gõ ghi chép **Đạt** (không nhảy trang; `Alt+M`, `Ctrl+K` vẫn mở có chủ đích). Xoá ghi chép từ thẻ 2 khi thẻ 1 đang gõ: toast báo rõ *"Ghi chép này đã bị xoá ở cửa sổ khác. Chữ của bạn được lưu thành ghi chép mới."*, **Đạt**. **Lỗi:** `js/core/speech.js` không có điều phối âm thanh giữa các thẻ (**G-08**). *(Đồng hồ thi thật khi thẻ ẩn: xem Chưa chạy).* |
| 7 | **Máy ngủ rồi thức (nhảy 3 giờ, qua nửa đêm 22:30 → 01:30)** | **Đạt** | Đề thi thử 12 phút tự nộp khi hết giờ (tính theo giờ thực, không treo ở `12:00`); ngày trên Hôm nay tự sang `Thứ Tư, 30/12/2026`; thẻ đến hạn tự tăng `8 → 11`; lượt ôn lúc `01:30` ghi đúng vào `daily["2026-12-30"]`. *(Ghi chú nhỏ về thông báo tự nộp và chuỗi ngày học: **G-13**).* |
| 8 | **Tốc độ sổ lớn (3.000 từ, 200 ghi chép, 60 buổi, 20.000 lượt ôn) + CPU 4× + 5 thẻ** | **Lỗi** | 4/9 thao tác vượt ngưỡng 500 ms (**G-09**); xem chi tiết bảng mục 4. Bộ nhớ JS rất nhẹ (**24,6 MB**). |

**Tổng hợp 8 mục chính:** **1 Đạt · 7 Lỗi · 0 Chưa chạy** *(riêng các phép kiểm con chưa thực hiện hết được liệt kê rõ ở mục 6).*

---

## 4. Bảng đo tốc độ (Mục 8)

Điều kiện: `3.000` từ vựng, `200` ghi chép, `60` buổi học, `20.000` lượt ôn ghi vào máy chủ (bộ nhớ trình duyệt giữ tối đa `5.000` theo `TA.srs.LOG_CAP` sau đồng bộ/reload), `5` thẻ trình duyệt cùng mở, CPU chậm **4×** (`Emulation.setCPUThrottlingRate: 4`).

| Thao tác | Thời gian đo (ms) | Vượt 500 ms? | Ghi chú |
| --- | ---: | :---: | --- |
| Nạp dữ liệu mẫu & `settle()` (không throttle) | 1.321 | — | Riêng `settle()` 1.132 ms |
| Đổi trang → **Hôm nay** (`#/`) | **62** | Không | Rất nhanh |
| Đổi trang → **Lịch** (`#/calendar`, 60 buổi) | **100** | Không | Rất nhanh |
| Đổi trang → **Ôn tập** (`#/review`) | **171** | Không | Nhanh |
| **Chấm một thẻ ôn** (`data-grade="3"`) | **295** | Không | Đạt |
| Đổi trang → **Tiến độ** (`#/progress`) | **405** | Không | Đạt (với 5.000 lượt ôn trong RAM) |
| **Lật thẻ ôn** (`Hiện đáp án`) | **609** | **Có** | > 500 ms (CPU 4×) |
| **Gõ tìm không dấu** trong 3.000 từ (`"kim day be dac biet"`) | **635** | **Có** | Tìm đúng `needleword` |
| Đổi trang → **Từ vựng** (`#/vocab`, 3.000 từ) | **885** | **Có** | > 500 ms (CPU 4×) |
| Đổi trang → **Ghi chép** (`#/notes`, 200 bài) | **1.021** | **Có** | Chậm nhất |
| **Bộ nhớ JS** (`usedJSHeapSize`) | 24,6 MB | — | Ổn định, nhẹ |

*Đo thêm ở Mục 5 (mạng chậm CDP 800 ms, 30 KB/s): thêm 1 từ và lưu lên máy chủ mất **1.256 ms**.*

---

## 5. Bảng lỗi (xếp nặng trước)

| Mã | Mức | Mô tả | Bước tái hiện | Thực tế vs Mong đợi | Bằng chứng | Tệp:dòng | Gợi ý sửa (1 câu) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **G-01** | **P0** | Mở đến **6 thẻ trình duyệt** làm cạn 6 kết nối HTTP/1.1 và **treo cứng toàn bộ Nhịp ở mọi thẻ** (không tải trang, không lưu được) | 1. Chạy máy chủ Nhịp.<br>2. Mở lần lượt 6 thẻ vào `http://127.0.0.1:5259/#/` trong cùng trình duyệt.<br>3. Gọi `fetch('/api/health')` ở thẻ 1. *(Tái hiện 2/2)* | Thực tế: thẻ 1–5 mở trong 485–639 ms; **thẻ 6 timeout 8 s**, `/api/health` ở thẻ 1 **timeout 5 s**.<br>Mong đợi: mở 6+ thẻ vẫn tải và lưu bình thường. | `.tmp/qa-g/tai-hien/g01-sse-6-tabs.mjs` | `js/core/remote.js:730` | Chỉ mở **1** kết nối SSE duy nhất qua `SharedWorker` hoặc bầu 1 thẻ dẫn đầu rồi chuyển sự kiện qua `BroadcastChannel`. |
| **G-02** | **P1** | Hai thẻ cùng làm một bài **quiz**: thẻ sau trả lời câu khác làm **mất âm thầm đáp án của thẻ trước** | 1. Mở cùng 1 bài Part 5 ở Thẻ 1 và Thẻ 2, bấm Bắt đầu ở cả hai.<br>2. Thẻ 1 chọn đáp án `q1` → Kiểm tra.<br>3. Thẻ 2 nhảy sang `q2` → chọn đáp án → Kiểm tra. *(Tái hiện 2/2)* | Thực tế: máy chủ chỉ còn `quizRun.answers = ["q2"]`, **`q1` biến mất không báo**.<br>Mong đợi: hợp nhất `answers` theo câu hoặc báo xung đột lượt làm dở. | `.tmp/qa-g/tai-hien/g03-quiz-overwrite.mjs` | `js/features/quiz.js:39-50` | Đọc `e.quizRun` mới nhất trong kho trước khi ghi để gộp `answers` theo `qid`, hoặc khoá/báo khi `savedAt` lệch. |
| **G-03** | **P1** | Thay đổi chưa gửi của **thẻ đã đóng** nằm trong `outbox` **không tự gửi** khi các thẻ còn mở kết nối lại | 1. Mở Thẻ 1 và Thẻ 2.<br>2. Tắt máy chủ Nhịp, thêm ghi chú ở Thẻ 2, chờ 1 s rồi đóng Thẻ 2.<br>3. Bật lại máy chủ, chờ Thẻ 1 kết nối lại. *(Tái hiện 2/2)* | Thực tế: dữ liệu Thẻ 2 vẫn nằm yên trong `localStorage` (`hasNoteOnServer: false`); chỉ sau khi bấm `F5` ở Thẻ 1 mới lên máy chủ.<br>Mong đợi: thẻ đang sống tự quét và gửi hộp thư đi mồ côi khi kết nối lại. | `.tmp/qa-g/tai-hien/g02-closed-tab-outbox.mjs`, `.tmp/qa-g/anh/m5-offline-save-state.png` | `js/core/remote.js:286,480` | Cho phép `retryNow()` / `es.onopen` gọi lại hàm quét hộp thư đi của các thẻ không còn sống (hoặc dùng `navigator.locks` / timestamp). |
| **G-04** | **P2** | **Ghi chép (`#/notes`) không tự động lưu**, người học hay nhảy thẻ không bấm Lưu sẽ tưởng đã lưu (chỉ bảo vệ bằng hộp hỏi khi rời) | 1. Mở ghi chép ở `#/notes?id=...`, bấm Viết, gõ 7 dòng.<br>2. Đổi qua thẻ khác không bấm `Lưu`, kiểm tra `/api/state`. | Thực tế: máy chủ chỉ giữ dòng gốc (`noteBodyLines: 1/8`), nhãn góc phải vẫn ghi `"Lưu trên máy"`.<br>Mong đợi: tự lưu nháp hoặc ghi rõ trạng thái `"Chưa lưu"` nổi bật cạnh đồng hồ/thanh đầu. | `.tmp/qa-g/out-m1v2.json`, `.tmp/qa-g/out-m3.json` | `js/features/notes.js:711-723,1060-1102` | Tự lưu bản nháp vào `localStorage` (hoặc tự lưu sau 2 s ngừng gõ khi không xung đột) để hợp với người dùng không bấm Lưu. |
| **G-05** | **P2** | Trang **Hôm nay** ẩn dòng `"Đề đang thi dở · Thi tiếp"` khi đề đó là `pend[0]`, và không nhắc `quizRun` đang dở | 1. Vào đề mẫu ngắn Reading, bấm **Vào phòng thi** (đồng hồ 12:00 chạy).<br>2. Mở `#/quiz/<part5>`, làm 2 câu rồi rời.<br>3. Quay về `#/`. | Thực tế: Hôm nay chỉ hiện *"3 bài tập chưa làm — Đề mẫu ngắn: Reading — Vào phòng thi"*, không báo đang thi dở/còn giờ và không nhắc quiz dở.<br>Mong đợi: ưu tiên báo *"Đề đang thi dở · còn 11:59 · Thi tiếp"* và lối tắt bài quiz làm dở. | `.tmp/qa-g/anh/m3v2-home-reminders.png`, `.tmp/qa-g/out-m3v2.json` | `js/features/dashboard.js:65-72` | Bỏ điều kiện ẩn `!(pend[0].id === examNext.id)` khi `examNext.examRun` tồn tại và thêm dòng lối tắt cho bài có `quizRun`. |
| **G-06** | **P2** | Rời giữa chừng **chép chính tả** (chữ đang gõ), **form thêm từ**, và **nhập CSV** làm mất chữ mà **không cảnh báo** | 1. Gõ dở câu chép chính tả hoặc dán 2 dòng vào `Nhập nhiều từ / CSV`.<br>2. Bấm về Hôm nay hoặc `F5`. | Thực tế: `guard: null`, chữ vừa gõ mất sạch (`valAfterReload: ""`, `saved: false`).<br>Mong đợi: hỏi xác nhận khi ô có dữ liệu chưa gửi hoặc giữ nháp tạm trong phiên. | `.tmp/qa-g/out-m3v2.json`, `.tmp/qa-g/out-m3.json` | `js/features/dictation.js` (không có `beforeunload`/nháp câu), `js/features/shared/forms.js` (không có `guard`) | Thêm `ctx.guard` nhẹ khi ô gõ chép chính tả, form thêm từ hoặc ô dán CSV đang có chữ chưa lưu/kiểm tra. |
| **G-07** | **P2** | Khi **tra từ trực tuyến** gặp Wi-Fi yếu/treo, không có **nút Huỷ** và không có **nút Thử lại** tại chỗ | 1. Bật `dict.online`, làm chậm/lỗi mạng ngoài.<br>2. `#/vocab` → Thêm từ → `budget` → **Tra trực tuyến**. | Thực tế: nút khoá ở `"Đang tra…"` (không chặn gõ nghĩa tay), sau khi lỗi chỉ hiện toast, không có nút Huỷ/Thử lại ngay trên khung từ điển.<br>Mong đợi: có nút Huỷ (`AbortController`) khi chờ lâu và nút Thử lại cạnh thông báo lỗi. | `.tmp/qa-g/anh/m4-dict-online-weak.png`, `.tmp/qa-g/out-m4.json` | `js/features/shared/forms.js:358-385` | Gắn `AbortController` cho `W.dict(..., { online: true })` kèm nút **Huỷ** khi chờ > 1 s và giữ nút **Thử lại**. |
| **G-08** | **P2** | Không có điều phối âm thanh giữa nhiều thẻ: hai thẻ có thể phát âm hoặc nghe chép chính tả **chồng tiếng lên nhau** | Kiểm tra `js/core/speech.js` và mở 2 thẻ `#/review` gọi `TA.ui.speak` đồng thời. | Thực tế: `js/core/speech.js` không nghe `BroadcastChannel` hay `storage` để dừng thẻ kia (trong headless không xuất hiện tiếng thật do autoplay).<br>Mong đợi: khi thẻ mới bắt đầu phát âm/băng nghe, thẻ cũ tự dừng. | `.tmp/qa-g/out-m6.json` (`audioCoord`) | `js/core/speech.js` (thiếu kênh báo liên thẻ) | Gửi thông điệp `play` kèm `tabId` qua `BroadcastChannel('nhip-audio')` để các thẻ khác gọi `stop()`. |
| **G-09** | **P2** | Sổ lớn (3.000 từ, 200 ghi chép, 60 buổi, 20.000 lượt ôn) + CPU 4× + 5 thẻ: **4 thao tác quá 500 ms** | Chạy `.tmp/qa-g/m8-scale-perf.mjs` với dữ liệu mục 4. | Thực tế: `#/notes` **1.021 ms**, `#/vocab` **885 ms**, tìm không dấu **635 ms**, lật thẻ **609 ms**.<br>Mong đợi: mỗi thao tác ≤ 500 ms trên máy yếu. | `.tmp/qa-g/out-m8.json` | `js/features/notes.js`, `js/features/vocab.js`, `js/features/review.js` (chưa profile từng hàm — đoán) | Phân trang/vẽ dần danh sách ghi chép và cache chuỗi `fold()` khi tìm kiếm từ vựng để giảm thời gian render. |
| **G-10** | **P3** | Cùng sửa **cùng một trường** ở `#/settings` trên 2 thẻ thì thẻ lưu sau ghi đè âm thầm (không báo) | 1. Mở `#/settings` ở 2 thẻ.<br>2. Thẻ 1 đổi `dailyNewLimit=25`, lưu (Thẻ 2 tự cập nhật `25`).<br>3. Thẻ 2 lưu `40` mà không có xác nhận khác biệt. | Thực tế: lưu thẳng `40`, báo `"Đã lưu cài đặt"`.<br>Mong đợi: có thể chấp nhận được ở cài đặt, tốt hơn nếu chỉ báo nhẹ khi giá trị gốc đã đổi. | `.tmp/qa-g/out-extras.json` | `js/features/settings.js` (chưa đọc dòng hàm submit) | Có thể bỏ qua hoặc chỉ cảnh báo nếu giá trị lúc mở form khác giá trị vừa nhận qua SSE. |
| **G-11** | **P3** | *(Tái phát B-09)* `#/sw` lộ chuỗi `%LOCALAPPDATA%\Programs\Nhip`; `#/visual-dict` trống gắn cứng *4800 Visual TOEIC* | Mở `#/sw` (chưa cài bộ máy) và `#/visual-dict` (chưa có sách). | Thực tế: hiện nguyên đường dẫn kỹ thuật và tên sách cố định. | `.tmp/qa-g/out-m4.json`, `.tmp/qa-g/anh/m4-sw-missing.png` | `js/features/visual-dict.js:305-314` (từ B); `js/features/sw.js` (đoán) | Viết hướng dẫn ngắn bằng lời thường, để đường dẫn kỹ thuật trong mục chi tiết mở rộng. |
| **G-12** | **P3** | Đề thi tự nộp sau khi máy ngủ 3 giờ (`0/15`) không giải thích do hết giờ khi máy ngủ; chuỗi ngày học nhảy `1 → 2 → 3` lúc qua nửa đêm | Chạy `.tmp/qa-g/m7-sleep-wake.mjs` (nhảy `22:30 → 01:30`). | Thực tế: tự nộp `0/15`, và `settlePast` + đề tự nộp khiến chuỗi ngày tăng dù hôm 29/12 chưa học.<br>Mong đợi: ghi chú nhẹ *"hết giờ lúc bạn rời/máy ngủ"* và cân nhắc không tính đề bỏ trống `0/15` là giữ nhịp. | `.tmp/qa-g/out-m7.json` | `js/domain/stats.js:21-22`, `js/app.js:311` | Thêm câu giải thích khi thời gian vắng > thời lượng đề và chỉ cộng `activityByDay` khi đề có ít nhất 1 câu trả lời. |
| **G-13** | **P3** | *(Tái phát B-17)* Worktree chưa build `data/content.js` sinh 2 lỗi console (`404` và `MIME type 'text/plain'`) mỗi lần mở trang | Mở bất kỳ trang nào. | Thực tế: console báo lỗi `404` + sai MIME cho `data/content.js`. | Log `errors` trong mọi `out-m*.json` | `tools/server.mjs` (đoán trả 404 mặc định `text/plain`) | Trả `200` rỗng `application/javascript` hoặc `404` với `Content-Type: application/javascript` cho `/data/content.js` nếu chưa có tệp. |

---

## 6. Chưa chạy

- **Kiểm tra bản cập nhật tự động, tải ảnh từ vựng thật (Wikimedia/Openverse), và chạy sao lưu lên thư mục đám mây:** không gọi mạng ngoài thật và bị cấm bấm nút sao lưu đám mây / tải mô hình.
- **Đo thời gian thực khi hai thẻ cùng phát tệp MP3/WAV thật hoặc giọng đọc TTS thật:** Chromium headless không phát loa/autoplay bị chặn (`p1Events: []`, `p2Events: []` trong `out-m6.json`); kết luận **G-08** dựa trên đọc mã nguồn `js/core/speech.js`.
- **Đồng hồ thi thật khi thẻ bị ẩn trong thời gian dài:** trong script `m6`, ta bấm sai nút `"Bắt đầu"` thay vì `"Vào phòng thi"` nên chưa đo được delta đồng hồ khi `visibilityState === 'hidden'`. *(Riêng ở Mục 7 với `page.clock.fastForward('03:00:00')` đã xác nhận đồng hồ tính theo mốc giờ thực và tự nộp chính xác).*
- **Đóng hẳn trình duyệt khi có `outbox` chưa gửi rồi mở lại máy chủ và mở trình duyệt:** đã kiểm kỹ kịch bản đóng thẻ 2/3 trong cùng context + tắt/bật máy chủ + `reload()` (**G-03**), chưa kiểm kịch bản tắt hẳn tiến trình Chromium rồi mở lại.
- **Nói & Viết (`engine/`):** không có trong worktree này; chỉ kiểm tra thông báo khi thiếu.

---

## 7. Chưa chắc

- **G-09 (4 thao tác > 500 ms ở CPU 4×):** đã đo thực tế chắc chắn bằng Playwright + CDP CPU throttle `4×` (5 thẻ cùng mở). Tuy nhiên chưa chạy Performance Profiler để chỉ đích danh hàm chiếm CPU nhất trong `notes.js`, `vocab.js`, hay `review.js`.
- **Mức độ nghiêm trọng của `G-01` trên HTTP/2 hoặc trình duyệt khác:** Nhịp chạy `node:http` cục bộ (`HTTP/1.1` tại `http://127.0.0.1:<cổng>`), mà mọi trình duyệt phổ biến (Chrome, Edge, Firefox) đều giới hạn 6 kết nối HTTP/1.1/origin — nên `G-01` chắc chắn xảy ra với người học thật mở 6 thẻ trên Windows/macOS. Chưa kiểm trên Firefox/Safari.
- **Kiểm tra `G-08` (âm thanh chồng nhau):** chưa phát được âm thanh thật qua loa trong headless; kết luận thiếu điều phối đa thẻ dựa trên việc không tìm thấy `BroadcastChannel`, `storage`, hay `visibilitychange` trong `js/core/speech.js`.
- **`m4` endpoint `/api/cloud-backup` và `/api/image/search`:** trả `404` vì mình đoán sai đường dẫn API trực tiếp thay vì bấm UI (bị cấm bấm sao lưu đám mây), nên không báo thành lỗi máy chủ.
