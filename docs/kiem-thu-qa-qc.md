# Bộ test case QA/QC — Kiểm chứng 14 fix P0/P1 sau báo cáo Phase 1

**Dự án:** Nhịp TOEIC — nhánh `vibe/phase-1-vai-tro-mo-t`
**Nguồn phát hiện:** báo cáo rà soát QA Phase 1 ngày 2026-12-20 (28 phát hiện: P0×3, P1×11, P2×14; 33 case theo 6 persona)
**Phạm vi bộ test này:** 14 fix P0/P1 vừa sửa trong working tree (`git diff`): quiz.js (quizRun + q-nav button + audio lỗi), sw-library.js (confirm xoá đề + nút Đóng giữ token), sw-speaking-practice.js (khôi phục IndexedDB + banner + askRedo aria-modal/focus-trap/Esc + mic pill role=status), sw-grade.js (lỗi mạng hiện trong khối), sw-attempts.js (toast hydrat điểm), mw.js (detect offline), sw-writing-practice.js (cảnh báo nháp 2 tab), sw-review.js (catch từng nhánh + poll thử lại), exercises.js/mistakes.js/forms.js (fixedAt), sw.js (tabs Home/End), content-sync.js (bảo vệ quizRun), pages.css (.audio-err, button.q-dot).
**Tổng số case:** 89 — Suite 1: 41 · Suite 2: 14 · Suite 3: 26 · Suite 4: 8.

---

## 0. Cách dùng bộ test này

### 0.1 Môi trường chạy

- **Server mode (bắt buộc cho mọi case Nói & Viết):** mở `Nhip.cmd` → `http://127.0.0.1:5180`. Cần bộ máy Python `engine/` đã cài và đang chạy ngầm.
- **file:// mode:** nhấp đúp `index.html`. Chỉ chạy các case có ghi rõ "file://"; dữ liệu nằm trong localStorage.
- Mọi tên nút/route trong bộ test đã đối chiếu mã nguồn thật tại thời điểm lập (xem cột bằng chứng ở ma trận mục A).

### 0.2 Kỹ thuật giả lập sự cố (dùng chung, tham chiếu từ các case)

| Kỹ thuật | Cách làm |
|---|---|
| Mất mạng | DevTools (F12) → tab Network → tick **Offline** (khi tick, `navigator.onLine === false`) |
| Chặn riêng một endpoint | DevTools → Network → chuột phải request → **Block request URL** (hoặc block theo pattern, vd. `*/api/sw/*`, `*/analysis*`, `*/grades*`) |
| Audio hỏng | Block request URL của tệp audio, hoặc đổi tên tệp audio trong thư mục đề, rồi tải lại câu |
| IndexedDB bị chặn | Firefox → `about:config` → đặt `dom.indexedDB.enabled = false`; hoặc profile trình duyệt chặn site data |
| localStorage bị chặn | Cửa sổ Ẩn danh có chặn cookie/site data (Safari Private chặn `setItem`) |
| Xem IndexedDB | DevTools → Application → IndexedDB → `nhip-sw-recovery` → `recordings` |
| Xem/sửa store | DevTools → Console → `TA.store.get()` (đọc), `TA.store.update(s => { ... })` (sửa để giả lập dữ liệu) |
| Screen reader | NVDA trên Windows (miễn phí) |
| Mobile 375px | DevTools → Toggle device toolbar → 375×667, hoặc điện thoại thật |

### 0.3 Dữ liệu test tối thiểu (chuẩn bị 1 lần trước khi chạy cả bộ)

| Ký hiệu | Dữ liệu cần có |
|---|---|
| D1 | Một bài quiz thường ≥ 5 câu **đã có đáp án**, trong đó ≥ 1 câu có tệp audio |
| D2 | Một bài quiz đã làm ít nhất 1 lần có câu sai (để thử retry/regrade/fixedAt) |
| D3 | Một đề thi thử (kind mock) để vào phòng thi `#/exam/:id` |
| D4 | Một bài dictation có audio |
| D5 | Server mode: trong Thư viện `#/sw?tab=library` có một đề **Speaking** (video đã đánh mốc, trạng thái Ổn) và một đề **Writing** (không phải đề mặc định/builtin để xoá được) |
| D6 | Một phiên Speaking đã làm xong để mở `#/sw/review/:id`; tab "Bài đã làm" có ≥ 1 lượt trạng thái "Đã chấm" |
| D7 | Sổ lỗi sai `#/mistakes` có ≥ 5 lỗi chưa sửa (để ôn xoáy), trong đó ≥ 1 lỗi kèm audio |

ID cụ thể do người test điền khi chuẩn bị; các case tham chiếu theo ký hiệu D1–D7.

### 0.4 Quy ước cột

- Hai cột **"Kết quả thực tế"** và **"Đạt/Trượt"** cố ý để trống — người test điền khi chạy. Quy ước: **Đạt** = PASS, **Trượt** = FAIL (ghi kèm mô tả lỗi + ảnh chụp/console log).
- Mức ưu tiên của case = mức độ phát hiện mà case kiểm chứng (P0/P1/P2).
- Case đánh dấu *(test tay)* cần thiết bị thật (mic, NVDA, điện thoại) — giả lập DevTools không tái hiện đúng.

---

## A. Ma trận truy xuất (traceability)

Ánh xạ mỗi phát hiện P0/P1 từ báo cáo Phase 1 → fix trong working tree → các test case kiểm chứng.

| Phát hiện | Fix (bằng chứng file:line, working tree) | Test case kiểm chứng |
|---|---|---|
| P0-1 Quiz mất lượt làm khi tải lại | `quizRun` lưu sau mỗi thao tác + callout "Tiếp tục lượt dở"/"Bỏ lượt dở" — `js/features/quiz.js:53-70, :157-160, :366-385, :392-398`; bảo vệ khi sync — `js/domain/content-sync.js:351` | QA-P0-1-01…04; QA-REG-01, QA-REG-14; QA-ENV-01, QA-ENV-06; QA-A-02, QA-B-01, QA-C-01, QA-E-02, QA-F-04 |
| P0-2 Xoá đề không confirm; "Đóng" mất token | Confirm trước `DELETE /exam` — `js/features/sw-library.js:1329-1345`; Đóng chỉ ẩn trong phiên, giữ token — `:614-632, :1389-1394` | QA-P0-2-01…04; QA-REG-09, QA-REG-10; QA-A-01 |
| P0-3 Mất bản ghi Speaking khi tải lại | IndexedDB `nhip-sw-recovery` + banner khôi phục — `js/features/sw-speaking-practice.js:164-220, :361-407, :866-872, :1440-1446` | QA-P0-3-01…05; QA-ENV-07; QA-A-03, QA-E-01, QA-F-01 |
| P1-1 askRedo thiếu aria-modal/focus-trap/Esc | `role="alertdialog"` + `aria-modal` + bẫy Tab + Esc — `js/features/sw-speaking-practice.js:879-905` | QA-P1-1-01…03; QA-C-03, QA-D-02, QA-ENV-04 |
| P1-2 Lỗi mạng xoá khối chấm tự động | Lỗi hiện trong khối + dòng Desktop — `js/features/sw-grade.js:181-187, :295-303` | QA-P1-2-01…02; QA-F-03, QA-ENV-08 |
| P1-3 Hydrat điểm bắt lỗi im lặng | Đếm lỗi + toast 1 lần — `js/features/sw-attempts.js:358, :365-395` | QA-P1-3-01…02; QA-F-05, QA-ENV-08 |
| P1-4 Mic pill không role=status | `role="status"` trên nhãn mic — `js/features/sw-speaking-practice.js:107, :536` | QA-P1-4-01…02; QA-D-01, QA-ENV-05 |
| P1-5 Audio quiz/drill không trạng thái lỗi | `.audio-err` role="alert" — `js/features/quiz.js:502-513`; `js/features/mistakes.js:463-475`; `css/pages.css:835` | QA-P1-5-01…03; QA-A-04, QA-B-03, QA-D-04, QA-ENV-02, QA-ENV-03 |
| P1-6 q-nav là span không bấm được | `<button class="q-dot" data-goto>` + aria-current/aria-label — `js/features/quiz.js:275-281, :464-473`; `css/pages.css:831-833` | QA-P1-6-01…03; QA-B-02, QA-C-01, QA-D-03, QA-ENV-03, QA-ENV-04 |
| P1-7 MW không detect offline | Chặn `navigator.onLine === false` + toast — `js/features/mw.js:240-244` | QA-P1-7-01…02; QA-B-04, QA-E-03 |
| P1-8 Nháp Writing 2 tab last-write-wins | Sự kiện `storage` + toast cảnh báo (throttle 10 s) — `js/features/sw-writing-practice.js:328-338` | QA-P1-8-01…02; QA-F-02 |
| P1-9 Review refresh Promise.all không catch nhánh | Catch từng nhánh + poll 8 s thử lại — `js/features/sw-review.js:773-829` | QA-P1-9-01…03; QA-REG-13, QA-ENV-08 |
| P1-10 `fixed` không timestamp | `fixedAt` ISO ở 3 đường ghi — `js/domain/exercises.js:79, :148, :164, :280, :286`; `js/features/mistakes.js:375, :445`; `js/features/shared/forms.js:1328`; test tự động `tools/tests/mistake-fixedat.test.mjs` | QA-P1-10-01…04; QA-REG-02, QA-REG-08; QA-C-04, QA-E-04 |
| P1-11 Tabs #/sw thiếu Home/End | Home/End trong keydown tablist — `js/features/sw.js:476-490` | QA-P1-11-01…02; QA-C-02, QA-D-05, QA-ENV-04 |

---

## B. Các suite test case

### Suite 1 — Kiểm chứng 14 fix P0/P1 (41 case; mỗi fix ≥ 2 case: đường dương + đường âm/biên)

#### P0-1 — Lượt làm dở quiz (`quizRun`)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P0-1-01 | F5 giữa quiz → "Tiếp tục lượt dở" mở đúng câu, đáp án còn nguyên | P0 | App mở bằng Nhip.cmd hoặc file:// | D1 | 1) Mở `#/quiz/<id D1>` → bấm **Bắt đầu**<br>2) Câu 1: chọn đáp án B → **Kiểm tra** → **Câu tiếp**<br>3) Câu 2: chọn A → **Kiểm tra** → **Câu tiếp** (đang ở câu 3)<br>4) Bấm **F5**<br>5) Tại màn giới thiệu bấm **Tiếp tục lượt dở**<br>6) Bấm q-dot "1" để kiểm tra lại | Callout **"Bạn có lượt làm dở"** … "đã trả lời 2/5 câu" hiện ở màn giới thiệu; sau resume mở **đúng câu 3**; q-dot câu 1–2 giữ màu đúng/sai; q-dot "1" hiện lại đáp án B đã chọn kèm phản hồi chấm; đồng hồ tiếp tục từ `startedAt` gốc (quiz.js:53-70, :366-376) | | |
| QA-P0-1-02 | Nút X "Thoát bài": confirm đổi nội dung, lượt dở vẫn còn sau khi thoát | P0 | Đang làm dở quiz | D1 | 1) Vào quiz D1, làm dở 1 câu<br>2) Bấm nút **X** góc trên (aria-label "Thoát bài")<br>3) Đọc hộp xác nhận → bấm **Thoát**<br>4) Quan sát màn hiện ra<br>5) Bấm **F5** → mở lại `#/quiz/<id>` | Hộp confirm: tiêu đề **"Thoát bài đang làm?"**, nội dung **"Lượt làm dở được giữ lại trên máy — mở lại bài này để tiếp tục."**, nút xác nhận ghi **"Thoát"** (không còn cảnh báo "sẽ không được lưu"); sau Thoát màn giới thiệu hiện callout lượt dở; sau F5 callout vẫn còn (quiz.js:392-398) | | |
| QA-P0-1-03 | "Bỏ lượt dở" có confirm nguy hiểm: Huỷ giữ lại, đồng ý xoá hẳn | P0 | Đang có lượt dở (chạy QA-P0-1-01 bước 1–4 trước) | D1 | 1) Mở `#/quiz/<id>` thấy callout lượt dở<br>2) Bấm **Bỏ lượt dở**<br>3) Tại hộp confirm bấm **Huỷ**<br>4) Bấm **Bỏ lượt dở** lần nữa → bấm nút đỏ **Bỏ lượt dở**<br>5) Bấm **F5** → mở lại bài | Confirm: **"Bỏ lượt làm dở?"** + "Các câu đã trả lời trong lượt dở sẽ bị xoá, không khôi phục được." + nút **Huỷ** / nút đỏ **Bỏ lượt dở**; bấm Huỷ → callout vẫn còn; bấm đồng ý → callout biến mất, chỉ còn form **Bắt đầu**; sau F5 không còn lời nhắc nào (quiz.js:377-385) | | |
| QA-P0-1-04 | Nộp xong lượt resume: `quizRun` bị xoá, attempt được lưu | P0 | Có lượt dở 2/5 câu | D1 | 1) Bấm **Tiếp tục lượt dở**<br>2) Làm hết các câu còn lại → câu cuối bấm **Xem kết quả**<br>3) Quan sát màn kết quả và mục "Các lần làm"<br>4) Mở lại `#/quiz/<id>`<br>5) Console: `TA.store.get()` → tìm bài → kiểm tra field `quizRun` | Màn kết quả hiện "Kết quả · <tên bài>" với số câu đúng; "Các lần làm" có thêm 1 lượt; mở lại bài **không** còn callout lượt dở; trong store `quizRun` không còn trên bài (bị xoá khi finish — quiz.js:81) | | |

#### P0-2 — Xoá đề có confirm + nút "Đóng" giữ token khôi phục

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P0-2-01 | Xoá đề phải qua hộp xác nhận; xong hiện banner thùng rác | P0 | Server mode (Nhip.cmd + engine) | D5 | 1) Mở `#/sw?tab=library`<br>2) Tại dòng đề cần xoá bấm **Xoá đề**<br>3) Đọc hộp confirm → bấm nút đỏ **Xoá đề**<br>4) Quan sát danh sách và đầu trang | Confirm: **"Xoá đề khỏi thư viện?"** + `Đề "<tên>" sẽ chuyển vào thùng rác và khôi phục được trong 7 ngày. Các bài đã làm vẫn được giữ.` + nút **Huỷ** / **Xoá đề** (đỏ); sau đồng ý: đề biến mất khỏi danh sách; banner thùng rác hiện "Đã chuyển đề <tên> vào thùng rác… có thể khôi phục trong 7 ngày (Đóng chỉ ẩn thông báo này, đề vẫn trong thùng rác)" với nút **Khôi phục** + **Đóng** (sw-library.js:1329-1345, :623-632) | | |
| QA-P0-2-02 | Huỷ xác nhận xoá: đề còn nguyên, không có request DELETE | P0 | Server mode; DevTools mở tab Network | D5 | 1) Bấm **Xoá đề** tại 1 đề<br>2) Mở DevTools → Network<br>3) Tại confirm bấm **Huỷ** (hoặc phím **Esc**)<br>4) Quan sát danh sách + Network | Đề vẫn còn trong danh sách; banner không hiện; Network **không** ghi nhận request DELETE `/api/sw/exam` nào (confirm chặn trước khi gọi API — sw-library.js:1341-1342) | | |
| QA-P0-2-03 | "Đóng" banner chỉ ẩn tạm: F5 banner hiện lại, khôi phục được | P0 | Vừa xoá 1 đề (QA-P0-2-01) | D5 | 1) Trên banner bấm **Đóng**<br>2) Quan sát banner<br>3) Bấm **F5** tải lại `#/sw?tab=library`<br>4) Bấm **Khôi phục** trên banner<br>5) Quan sát danh sách | Bấm Đóng → banner ẩn ngay; sau F5 banner **hiện lại** với cùng đề (token còn trong localStorage — sw-library.js:1390-1394); bấm **Khôi phục** → đề trở lại danh sách, banner biến mất | | |
| QA-P0-2-04 | Xoá nhiều đề liên tiếp: mỗi lần đều hỏi, đủ token khôi phục | P1 (biên) | Thư viện có ≥ 2 đề xoá được | D5 (2 đề) | 1) Xoá đề A (qua confirm)<br>2) Xoá đề B (qua confirm)<br>3) Quan sát banner<br>4) Bấm **Đóng** trên item A<br>5) Bấm **F5** → quan sát<br>6) Khôi phục A, rồi khôi phục B | Mỗi lần xoá đều hiện confirm riêng; banner liệt kê cả 2 đề, mỗi item có nút **Khôi phục** riêng; Đóng item A chỉ ẩn A trong phiên; sau F5 cả 2 hiện lại; khôi phục từng đề đều thành công. Đối chiếu test tự động `tools/tests/sw-library.test.mjs` (assert `deleteConfirms = 2`) | | |

#### P0-3 — Khôi phục bản ghi Speaking dở (IndexedDB + banner)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P0-3-01 | Ghi Speaking → upload lỗi → F5 → banner khôi phục → "Tải lên lại" thành công *(test tay — mic)* | P0 | Server mode + engine; mic hoạt động | D5, D6 | 1) Mở `#/sw/speaking/<id>` → bấm **Cho phép & kiểm tra mic** → nói thử → chọn 1 câu bằng picker → bấm **Bắt đầu luyện 1 câu**<br>2) Đến lượt trả lời: mic pill hiện "Đang thu âm", nói vào mic<br>3) Trước khi hết giờ câu: DevTools → Network → **Offline**<br>4) Hết giờ: quan sát màn lỗi upload<br>5) Bấm **F5** → mở lại `#/sw/speaking/<id>`<br>6) Tắt Offline → bấm **Tải lên lại 1 bản ghi**<br>7) DevTools → Application → IndexedDB → `nhip-sw-recovery` → `recordings` | Bước 4: màn "Có 1 câu chưa tải lên được" ghi **"Bản ghi đã được lưu tạm trên máy — tải lại trang cũng không mất…"** + nút **Thử tải lại** (sw-speaking-practice.js:1443-1446); bước 5: đầu phòng luyện hiện banner **"Có 1 bản ghi nói chưa tải lên"** kèm "Câu <q> · <giờ>" + 2 nút **Tải lên lại 1 bản ghi** / **Xoá các bản ghi này** (:366-378); bước 6: toast xanh "Đã tải lên lại 1 bản ghi nói. Mở bài làm để xem.", banner biến mất; bước 7: store `recordings` **trống** (bản ghi bị xoá sau upload OK — :868-871) | | |
| QA-P0-3-02 | "Xoá các bản ghi này" có confirm: Huỷ giữ lại, Xoá thì mất hẳn | P0 | Đang có ≥ 1 bản ghi dở trong IndexedDB (từ QA-P0-3-01 bước 1–5, giữ Offline) | D5 | 1) Mở phòng luyện thấy banner khôi phục<br>2) Bấm **Xoá các bản ghi này**<br>3) Tại confirm bấm **Huỷ** → kiểm tra IndexedDB<br>4) Bấm **Xoá các bản ghi này** → bấm nút đỏ **Xoá**<br>5) Kiểm tra banner + IndexedDB | Confirm: **"Xoá các bản ghi dở?"** + "Các bản ghi chưa tải lên sẽ bị xoá khỏi máy, không khôi phục được." + nút **Huỷ** / **Xoá** (đỏ); Huỷ → banner và bản ghi trong IndexedDB còn nguyên; Xoá → banner biến mất + toast "Đã xoá các bản ghi dở." + `recordings` trống (sw-speaking-practice.js:401-407) | | |
| QA-P0-3-03 | Tải lên lại nhiều bản ghi: lỗi một phần báo đúng, giữ bản ghi lỗi để thử lại | P1 (biên) | Có 2 bản ghi dở của cùng phiên trong IndexedDB | D5 | 1) Tạo 2 bản ghi dở (lặp QA-P0-3-01 bước 1–5 cho câu 1 và câu 2, giữ Offline)<br>2) Mở lại phòng → banner "Có 2 bản ghi nói chưa tải lên"<br>3) Bật mạng nhưng Block request URL upload của câu 2<br>4) Bấm **Tải lên lại 2 bản ghi**<br>5) Quan sát toast + banner<br>6) Bỏ chặn → bấm **Tải lên lại 1 bản ghi** | Toast lỗi: **"Đã tải lên 1/2 bản ghi; 1 câu vẫn lỗi — kiểm tra Nhịp còn mở không rồi thử lại."**; banner thu còn đúng 1 bản ghi (câu 2); bản ghi câu 1 đã bị xoá khỏi IndexedDB; bước 6 thành công → toast ok, banner biến mất (sw-speaking-practice.js:379-399) | | |
| QA-P0-3-04 | IndexedDB bị chặn (riêng tư): luồng ghi âm không bị chặn, không crash *(test tay)* | P1 (biên) | Firefox với `dom.indexedDB.enabled=false` (hoặc profile chặn site data); server mode | D5 | 1) Mở phòng luyện Speaking<br>2) Kiểm tra mic → **Bắt đầu luyện 1 câu** → ghi âm câu 1 như bình thường<br>3) Quan sát Console có lỗi JS không<br>4) Cho upload lỗi (Offline) → xem màn "chưa tải lên được"<br>5) Bấm **F5** → mở lại phòng | Ghi âm, mic pill, đồng hồ, chuyển câu đều hoạt động, **không lỗi JS phá trang** (lỗi IndexedDB bị nuốt có chủ đích `.catch(() => {})` — sw-speaking-practice.js:220, :868); màn "chưa tải lên được" vẫn cho **Thử tải lại** trong phiên; sau F5 **không** có banner khôi phục (không lưu được) — giới hạn đã biết, ghi rõ vào cột Kết quả thực tế | | |
| QA-P0-3-05 | Rời phòng khi còn bản ghi chưa upload: guard đổi nội dung, mở lại thấy banner | P0 | Có 1 câu chưa tải lên được (đang Offline) | D5 | 1) Tại màn "Có 1 câu chưa tải lên được" bấm **Thoát** (góc trên)<br>2) Đọc hộp guard → bấm **Rời phòng luyện**<br>3) Mở lại `#/sw/speaking/<id>` | Guard: **"Rời phòng luyện Speaking?"** + "Còn 1 câu chưa tải lên được. Bản ghi đã lưu tạm trên máy — mở lại phòng luyện để tải lên lại." + nút **Ở lại** / **Rời phòng luyện** (sw-speaking-practice.js:349-353); sau khi rời và mở lại: banner khôi phục hiện ở đầu phòng | | |

#### P1-1 — Hộp askRedo đạt chuẩn dialog (aria-modal, focus-trap, Esc)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-1-01 | askRedo có aria-modal, labelledby/describedby, focus vào nút đầu *(test tay — rút mic)* | P1 | Server mode; mic USB rời | D5 | 1) Bắt đầu ghi một câu Speaking<br>2) Giữa lúc "Đang thu âm", **rút jack mic USB** (hoặc tắt thiết bị thu trong Sound settings của Windows)<br>3) Khi hộp "Bản ghi câu <q> có vấn đề" hiện ra: DevTools → Elements → inspect `section.sw-redo-card`<br>4) Quan sát focus | Section có đủ `role="alertdialog"`, `aria-modal="true"`, `aria-labelledby="sw-redo-title"`, `aria-describedby="sw-redo-desc"`; tiêu đề "Bản ghi câu <q> có vấn đề"; focus tự động nằm trên nút **Làm lại câu này** (sw-speaking-practice.js:882-905) | | |
| QA-P1-1-02 | Focus trap: Tab/Shift+Tab chỉ luẩn quẩn trong hộp | P1 | Hộp askRedo đang mở (QA-P1-1-01 bước 1–3) | D5 | 1) Với hộp đang mở, bấm **Tab** 4 lần liên tiếp<br>2) Bấm **Shift+Tab** 2 lần<br>3) Quan sát focus sau mỗi phím | Focus chỉ chuyển qua lại giữa 2 nút **Làm lại câu này** và **Giữ bản ghi, làm tiếp**, không bao giờ thoát ra phần tử phía sau trang; Shift+Tab từ nút đầu nhảy về nút cuối (bẫy Tab — sw-speaking-practice.js:889-903) | | |
| QA-P1-1-03 | Esc đóng hộp = giữ bản ghi, phiên tiếp tục không mất dữ liệu | P1 | Hộp askRedo đang mở | D5 | 1) Bấm **Esc**<br>2) Quan sát hộp và trạng thái phiên<br>3) Tiếp tục làm câu tiếp theo | Hộp đóng ngay; phiên **không** bị huỷ — bản ghi câu lỗi được giữ (tương đương bấm "Giữ bản ghi, làm tiếp"); mic không kẹt ở "Đang thu âm"; làm tiếp câu sau bình thường (Esc → `done(false)` — sw-speaking-practice.js:890-893) | | |

#### P1-2 — Lỗi mạng hiện trong khối chấm (sw-grade)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-2-01 | Mất kết nối bộ máy: khối "Chấm tự động" hiện lỗi trong khối thay vì biến mất | P1 | Server mode; engine đang chạy | D6 | 1) Mở `#/sw/review/<id phiên>` → cuộn tới khối **Chấm tự động (Claude Code)** → xác nhận khối đang hiện trạng thái bình thường<br>2) Tắt bộ máy (đóng cửa sổ engine/Python) hoặc Block `*/api/sw/*`<br>3) Bấm **F5**<br>4) Quan sát khối chấm | Khối **không biến mất**; hiện chữ đỏ trong khối: **"Chấm tự động (Claude Code): không kiểm tra được trạng thái — có thể mất kết nối tới bộ máy Nhịp. Kiểm tra Nhịp còn mở không rồi tải lại trang. Các cách chấm khác (MCP, tự rà) vẫn dùng được."** (sw-grade.js:295-303) | | |
| QA-P1-2-02 | Dòng trạng thái Claude Desktop hiện lỗi thay vì bị xoá trắng | P1 | Như QA-P1-2-01 | D6 | 1) Cùng trang review, tìm dòng trạng thái kết nối Claude Desktop (khu vực chấm qua MCP)<br>2) Giữ bộ máy tắt → **F5**<br>3) Quan sát dòng trạng thái<br>4) Bật lại bộ máy → **F5** | Khi lỗi: dòng hiện chữ đỏ **"Không kiểm tra được trạng thái kết nối Claude Desktop (mất kết nối tới bộ máy?). Tải lại trang để thử lại."** thay vì bị xoá trắng (sw-grade.js:181-187); khi bộ máy sống lại: dòng trở về trạng thái bình thường | | |

#### P1-3 — Hydrat điểm nền báo lỗi bằng toast (sw-attempts)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-3-01 | Lỗi nạp điểm nền hiện toast 1 lần thay vì im lặng | P1 | Server mode; bộ máy có thể tắt | D6 | 1) Tắt bộ máy (hoặc Block `*/api/sw/*`)<br>2) Mở `#/sw?tab=attempts`<br>3) Chọn bộ lọc trạng thái **Đã chấm**<br>4) Quan sát badge điểm và toast | Badge điểm các lượt không hiện số; xuất hiện toast lỗi (tự ẩn sau 8 giây): **"Không đọc được điểm của N lượt (mất kết nối tới bộ máy?). Tải lại trang để thử lại."** — đúng **1** toast dù nhiều lượt lỗi (sw-attempts.js:392-395) | | |
| QA-P1-3-02 | Không spam toast khi danh sách vẽ lại; hồi phục khi bộ máy sống lại | P2 (biên) | Như QA-P1-3-01, toast đã hiện 1 lần | D6 | 1) Giữ bộ máy tắt, đổi bộ lọc trạng thái qua lại 3–4 lần (Mọi trạng thái → Đã chấm → Chờ chấm)<br>2) Đếm số toast lỗi xuất hiện<br>3) Bật lại bộ máy → **F5** → mở tab **Đã chấm** | Bước 2: không có toast lỗi mới (cờ `scoreWarnShown` chỉ cho 1 lần mỗi lần gắn trang — sw-attempts.js:358, :392); bước 3: badge điểm hiện đủ số cho các lượt đã chấm | | |

#### P1-4 — Mic pill có `role="status"`

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-4-01 | Nhãn mic có role="status" và đổi text đúng theo trạng thái | P1 | Server mode | D5 | 1) Mở `#/sw/speaking/<id>`<br>2) DevTools → Elements → inspect span `[data-sw-sp-mic-label]`<br>3) Bấm **Cho phép & kiểm tra mic** → quan sát nhãn<br>4) Bấm **Bắt đầu luyện 1 câu** → đến lượt trả lời → quan sát nhãn<br>5) Hết lượt trả lời → quan sát nhãn | Span có `role="status"`; nhãn đổi **"Mic tắt" → "Mic sẵn sàng"** (sau kiểm tra mic) **→ "Đang thu âm"** (khi ghi) **→ "Mic sẵn sàng"** (hết lượt) — sw-speaking-practice.js:107, :536 | | |
| QA-P1-4-02 | NVDA tự động đọc trạng thái mic khi đổi *(test tay — NVDA)* | P1 | NVDA đang chạy | D5 | 1) Bật NVDA<br>2) Thực hiện lại các bước đổi trạng thái mic như QA-P1-4-01<br>3) Lắng nghe NVDA | Mỗi lần nhãn đổi, NVDA **tự đọc** nội dung mới ("Đang thu âm", "Mic sẵn sàng") mà không cần di chuyển con trỏ đọc — nhờ `role="status"` (aria-live="polite" ngầm định) | | |

#### P1-5 — Audio lỗi có trạng thái rõ (quiz + drill)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-5-01 | Quiz: audio hỏng hiện chữ đỏ role="alert", vẫn làm bài được | P1 | Bài quiz có câu nghe; audio bị chặn (xem 0.2) | D1 | 1) Block request URL tệp audio của câu nghe<br>2) Mở `#/quiz/<id>` → **Bắt đầu** → điều hướng tới câu có audio<br>3) Bấm play trên nút nghe<br>4) Quan sát vùng cạnh audio<br>5) Vẫn chọn đáp án → **Kiểm tra** | Dưới nút nghe hiện dòng chữ đỏ: **"Không tải được tệp âm thanh. Kiểm tra tệp đính kèm của bài hoặc thử lại sau."** với `role="alert"` (class `.audio-err` — pages.css:835); câu vẫn chọn được đáp án và chấm bình thường (quiz.js:502-513) | | |
| QA-P1-5-02 | Thông báo audio lỗi không nhân bản khi chuyển câu qua lại | P2 (biên) | Như QA-P1-5-01, đang ở câu audio lỗi | D1 | 1) Dùng q-nav nhảy sang câu khác rồi nhảy về câu audio lỗi 3 lần<br>2) Đếm số dòng thông báo lỗi cạnh audio | Chỉ có đúng **1** dòng `.audio-err` cạnh audio dù vào lại câu nhiều lần (có guard chống trùng — quiz.js:505) | | |
| QA-P1-5-03 | Mistake Drill: audio hỏng cũng báo lỗi trong phiên ôn xoáy | P1 | Sổ lỗi sai có lỗi kèm audio; audio bị chặn | D7 | 1) Mở `#/mistakes`<br>2) Bấm **Ôn xoáy 5 lỗi**<br>3) Điều hướng tới câu có audio → bấm play<br>4) Quan sát cạnh audio | Cạnh thẻ audio trong phiên ôn xoáy hiện cùng dòng chữ đỏ `.audio-err` `role="alert"` (mistakes.js:463-475); phiên ôn vẫn tiếp tục được | | |

#### P1-6 — q-nav thành `<button>` bấm/Tab được

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-6-01 | Bấm q-dot nhảy tới câu bất kỳ, aria-current đúng | P1 | Đang làm quiz dở (đã chấm câu 1, đang ở câu 2) | D1 | 1) Tại câu 2, bấm q-dot **"4"**<br>2) Quan sát câu hiển thị + q-dot<br>3) Bấm q-dot **"1"**<br>4) Quan sát | Nhảy tới câu 4; q-dot câu 4 có `aria-current="true"`, câu 2 mất aria-current; bấm q-dot "1" → câu 1 hiện lại **đúng trạng thái đã chấm** (đáp án bị khoá + khối phản hồi/giải thích), không phải form trống (quiz.js:464-473) | | |
| QA-P1-6-02 | q-dot tới được và bấm được bằng bàn phím, aria-label mô tả trạng thái | P1 | Như trên | D1 | 1) Bấm **Tab** từ vùng câu hỏi tới thanh q-nav<br>2) Đọc aria-label từng q-dot (DevTools hoặc NVDA)<br>3) Di chuyển focus tới q-dot "3" → bấm **Enter**<br>4) Quan sát | Mỗi q-dot là `<button>` focus được bằng Tab; aria-label dạng **"Câu 1: đúng" / "Câu 2: sai" / "Câu 3: chưa làm" / "Câu 4: đã chọn, chưa chấm"**; Enter trên q-dot nhảy tới câu đó (quiz.js:280) | | |
| QA-P1-6-03 | q-dot đủ lớn trên màn hình cảm ứng 375px *(test tay — mobile)* | P2 (biên) | DevTools 375×667 hoặc điện thoại thật | D1 | 1) Chuyển viewport 375px<br>2) Vào quiz, quan sát thanh q-nav<br>3) DevTools inspect đo kích thước q-dot<br>4) Bấm q-dot bằng ngón tay | Mỗi q-dot tối thiểu **36×36 px** (CSS `@media (pointer: coarse)` — pages.css:831, :833); bấm nhảy câu chính xác, không bấm nhầm ô bên cạnh; thanh q-nav không tràn ngang màn hình | | |

#### P1-7 — Merriam-Webster detect offline

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-7-01 | Offline: tra từ MW báo toast, không mở cửa sổ chết | P1 | DevTools → Network → Offline | D1 (trang có chữ tiếng Anh) | 1) Tick **Offline**<br>2) Bôi đen 1 từ tiếng Anh (vd. "accumulate")<br>3) Bấm nút tra **Merriam-Webster** nổi (hoặc **Alt+M** rồi Enter)<br>4) Quan sát toast + số tab trình duyệt | Toast thông tin (tự ẩn sau 6 giây): **"Đang không có kết nối mạng — tra Merriam-Webster cần Internet. Khi có mạng trở lại hãy thử lại."**; **không** có cửa sổ/tab mới nào mở ra (mw.js:241-244) | | |
| QA-P1-7-02 | Có mạng trở lại: tra từ hoạt động bình thường | P2 | Như trên | D1 | 1) Bỏ tick Offline<br>2) Bôi đen cùng từ → bấm nút MW | Cửa sổ tra Merriam-Webster mở ra bình thường với đúng từ vừa bôi đen — nhánh chặn offline không chặn nhầm khi online | | |

#### P1-8 — Cảnh báo nháp Writing khi 2 tab cùng sửa

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-8-01 | Tab kia ghi nháp cùng đề: tab đang sửa hiện toast cảnh báo | P1 | Server mode; 2 tab cùng mở `#/sw/writing/<id>/practice` | D5 | 1) Mở đề Writing ở **tab A** và **tab B** (cùng URL)<br>2) Ở tab A: gõ vài chữ vào textarea (nháp đang dirty)<br>3) Chuyển sang tab B: gõ nội dung khác → chờ autosave 5 giây ghi nháp<br>4) Chuyển về tab A → quan sát | Tab A hiện toast thông tin (9 giây): **"Nháp của đề này vừa được cập nhật ở một tab khác. Nội dung tab này có thể ghi đè lên — nếu đang sửa song song, hãy hợp nhất tay trước khi nộp."** (sw-writing-practice.js:330-337) | | |
| QA-P1-8-02 | Toast được tiết lưu 10 giây; tab không dirty không bị làm phiền | P2 (biên) | Như QA-P1-8-01 | D5 | 1) Tab B gõ liên tục 30 giây (nhiều lần autosave)<br>2) Đếm số toast ở tab A<br>3) Mở **tab C** cùng đề nhưng CHƯA gõ gì → tab B gõ tiếp → quan sát tab C | Tab A nhận tối đa **1 toast trong mỗi 10 giây** (throttle — sw-writing-practice.js:333-335); tab C (chưa dirty) **không** hiện toast nào (điều kiện `hasDirtyOrRunning`) | | |

#### P1-9 — Review Speaking: catch từng nhánh + poll thử lại

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-9-01 | Endpoint analysis lỗi thoáng qua: trang không sập, poll tự thử lại và hồi phục | P1 | Server mode; phiên đang có câu "Đang phân tích…" | D6 | 1) Mở `#/sw/review/<id>` khi phiên đang phân tích<br>2) DevTools → Block request URL pattern `*/analysis*`<br>3) Chờ ~10 giây quan sát trang<br>4) Bỏ chặn → chờ tối đa ~10 giây nữa | Trong lúc bị chặn: vùng tổng kết **không sập**, không màn lỗi toàn trang, chip trạng thái giữ dữ liệu cũ; sau khi bỏ chặn, poll ngầm (8 giây/lần — sw-review.js:817-819) tự gọi lại và dữ liệu phân tích hiện ra **không cần F5** | | |
| QA-P1-9-02 | Endpoint grades lỗi: giữ dữ liệu cũ, phần còn lại trang bình thường | P1 | Như trên | D6 | 1) Block pattern `*/grades*`<br>2) Bấm **F5** tải lại trang review<br>3) Quan sát toàn trang | Vùng điểm giữ dữ liệu cũ (hoặc trống có chủ đích) nhưng danh sách câu, trạng thái phiên, các chip khác vẫn hiển thị bình thường; không lỗi JS toàn trang (nhánh grades `.catch(() => null)` — sw-review.js:780, :787-790) | | |
| QA-P1-9-03 | Endpoint phiên chính lỗi: poll thử lại, trang không crash trắng | P1 (biên) | Như trên | D6 | 1) Block đúng endpoint `/sessions/<id>` (không chặn analysis)<br>2) Bấm **F5** → quan sát 15 giây<br>3) Bỏ chặn → chờ | Trang không trắng/crash; lỗi refresh được bắt ở vòng poll → thử lại mỗi 8 giây (sw-review.js:829); sau khi bỏ chặn dữ liệu phiên tự hiện ra | | |

#### P1-10 — `fixedAt` cho lỗi sai

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-10-01 | Tick tay "Đã làm lại đúng": ghi fixedAt, tooltip hiện ngày; bỏ tick xoá mốc | P1 | Sổ lỗi sai có lỗi chưa sửa | D7 | 1) Mở `#/mistakes?view=open`<br>2) Tại 1 lỗi bấm **Đã làm lại đúng**<br>3) Hover (hoặc focus) chip **Đã sửa** vừa hiện<br>4) Console: `TA.store.get()` → tìm mistake → đọc field `fixedAt`<br>5) Bấm lại **Đánh dấu chưa sửa** → kiểm tra `fixedAt` | Chip "Đã sửa" hiện; tooltip **"Đã sửa ngày 20/12/2026"** (đúng ngày chạy test); `fixedAt` là chuỗi ISO hợp lệ; sau bỏ tick: chip biến mất, `fixedAt = null`, lỗi trở lại danh sách "Chưa sửa" (mistakes.js:375, :443-446) | | |
| QA-P1-10-02 | Làm lại đúng trong quiz: fixedAt ghi 1 lần, giữ mốc khi đúng tiếp, xoá khi sai lại | P1 | Bài quiz có câu từng làm sai (đã sinh lỗi trong sổ) | D2 | 1) Làm quiz D2 **sai** câu X → lỗi X vào sổ (fixed=false)<br>2) Bấm **Làm lại N câu sai** → trả lời **đúng** câu X → kết thúc<br>3) Đọc `fixedAt` của lỗi X (lần 1)<br>4) Làm lại đúng câu X thêm 1 lần nữa → đọc `fixedAt` (lần 2)<br>5) Cố tình làm **sai** lại câu X → đọc `fixedAt` | Bước 3: fixed=true + `fixedAt` = thời điểm lần đầu sửa; bước 4: `fixedAt` **giữ nguyên** giá trị lần 1 (không ghi đè — exercises.js:164); bước 5: fixed=false + `fixedAt=null` (exercises.js:148) | | |
| QA-P1-10-03 | Ôn xoáy đủ 2 ngày: fixedAt ghi ở ngày thứ 2; sai lại reset streak | P1 | Lỗi chưa sửa; được phép sửa store qua Console để giả lập ngày | D7 | 1) Ôn xoáy lỗi Y hôm nay, trả lời **đúng** → quan sát chip **"Đúng 1/2 ngày"**<br>2) Console: đặt `drillStreak=1` và `drillLastAt` = ngày hôm qua (ISO) cho lỗi Y<br>3) Ôn xoáy lỗi Y lần nữa hôm nay, trả lời **đúng** → đọc fixed/fixedAt/drillStreak<br>4) Ôn xoáy lần nữa nhưng trả lời **sai** → đọc lại | Bước 1: drillStreak=1, chưa fixed; bước 3: drillStreak=2 → fixed=true + `fixedAt` = hôm nay (exercises.js:280); bước 4: drillStreak=0, fixed=false, `fixedAt=null` (exercises.js:286). Kiểm chứng nhanh bằng test tự động: `node --test tools/tests/mistake-fixedat.test.mjs` | | |
| QA-P1-10-04 | Bản ghi lỗi cũ (không fixedAt) không vỡ; form sửa bài ghi fixedAt đúng | P1 (biên) | Có lỗi đã fixed; được phép sửa store | D7 | 1) Console: tìm 1 lỗi đã fixed, chạy `delete m.fixedAt`<br>2) Mở `#/mistakes?view=fixed` → hover chip **Đã sửa**<br>3) Mở form sửa bài chứa lỗi đó (nút Sửa trên thẻ lỗi) → tick **Đã làm lại đúng** → Lưu<br>4) Đọc `fixedAt`<br>5) Chạy `node --test tools/tests/mistake-fixedat.test.mjs` | Bước 2: tooltip hiện **"Đã đánh dấu đã sửa"** (không hiện "Invalid Date", không vỡ — mistakes.js:375); bước 4: `fixedAt` được ghi lần đầu (forms.js:1328); bước 5: **3/3 test pass** | | |

#### P1-11 — Tabs `#/sw` hỗ trợ Home/End

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-P1-11-01 | Home/End chuyển tới tab đầu/cuối | P1 | Server mode (tablist #/sw đủ 3 tab) | D5 | 1) Mở `#/sw`<br>2) Bấm **Tab** tới tablist "Mục Nói & Viết" (focus ở tab đang chọn)<br>3) Bấm **End**<br>4) Quan sát tab được chọn + URL<br>5) Bấm **Home** → quan sát | End → tab cuối **"Cấu trúc chuẩn TOEIC"** được chọn (`aria-selected="true"`), panel đổi, URL thành `#/sw?tab=overview`, focus nằm trên tab đó; Home → tab đầu **"Thư viện & Thêm đề"**, URL `#/sw?tab=library` (sw.js:482-483) | | |
| QA-P1-11-02 | ArrowLeft/Right vẫn wrap-around, aria-selected cập nhật | P2 | Như trên | D5 | 1) Focus tab giữa (**Bài đã làm**)<br>2) Bấm **ArrowRight** 2 lần (qua tab cuối → wrap về tab đầu)<br>3) Bấm **ArrowLeft** 1 lần<br>4) Kiểm tra `aria-selected` từng tab | ArrowRight từ tab cuối wrap về tab đầu; ArrowLeft ngược lại; đúng **1** tab có `aria-selected="true"` tại mọi thời điểm; panel và URL đồng bộ (sw.js:484-490) | | |

### Suite 2 — Hồi quy các luồng lân cận bị chạm (14 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-REG-01 | Quiz làm hết luồng thường: kết quả, attempt, mistakes, quizRun xoá | P1 | — | D1 | 1) Mở quiz D1 → **Bắt đầu** → làm hết 5 câu (cố tình sai 1 câu) → **Xem kết quả**<br>2) Quan sát màn kết quả<br>3) Mở `#/mistakes`<br>4) Mở lại `#/quiz/<id>` | Màn kết quả hiện đúng số câu đúng/%; "Các lần làm" +1 attempt; câu sai tự vào Sổ lỗi sai kèm mức tự tin đã chọn; mở lại bài không còn callout lượt dở — fix P0-1 không phá luồng finish cũ | | |
| QA-REG-02 | "Làm lại N câu sai": attempt retry không ghi đè điểm tổng; đúng câu sai → fixed + fixedAt | P1 | D2 có lỗi từ lần làm trước | D2 | 1) Tại màn kết quả (hoặc intro) bấm **Làm lại N câu sai**<br>2) Làm đúng hết → **Xem kết quả**<br>3) So sánh trường điểm tổng của bài trước/sau<br>4) Mở `#/mistakes?view=fixed` | Chỉ các câu sai lần trước được hỏi; attempts có thêm 1 lượt đánh dấu retry nhưng điểm tổng/predicted của bài **không** bị ghi đè (nhánh `if (!quiz.retry)` trong finish); các lỗi làm đúng nay nằm trong tab "Đã sửa" kèm fixedAt | | |
| QA-REG-03 | "Chấm lại theo đáp án mới" sau khi đáp án đổi | P1 | Được phép sửa đề | D2 | 1) Mở form sửa bài D2 → đổi đáp án 1 câu đã làm → Lưu<br>2) Mở `#/quiz/<id>` → quan sát callout<br>3) Bấm **Chấm lại theo đáp án mới**<br>4) Mở `#/mistakes` | Intro hiện callout "Đáp án đã thay đổi ở 1 câu bạn làm lần trước." kèm nút **Chấm lại theo đáp án mới**; bấm → toast "Đã chấm lại: X/Y câu đúng"; lỗi không còn sai theo đáp án mới được gỡ/đánh dấu **"Đáp án đã đổi"** (voided) khỏi sổ lỗi | | |
| QA-REG-04 | Phòng thi: F5 giữa giờ → resumeNotice → Tiếp tục đúng câu, đồng hồ không cộng thêm | P1 | — | D3 | 1) Mở `#/exam/<id>` → bắt đầu thi → làm 2–3 câu<br>2) Bấm **F5** → mở lại `#/exam/<id>`<br>3) Quan sát resumeNotice → bấm **Tiếp tục**<br>4) So sánh đồng hồ trước/sau F5 | ResumeNotice hiện 3 nút **Tiếp tục** / **Nộp bài với các câu đã làm** / **Huỷ lần thi này**; Tiếp tục → đúng câu đang làm dở, đáp án còn nguyên; đồng hồ tiếp tục từ deadline ISO tuyệt đối, **không** cộng thêm thời gian đã rời trang | | |
| QA-REG-05 | Phòng thi: hết giờ Reading tự nộp đúng deadline | P1 | Được phép chỉnh store để deadline gần | D3 | 1) Bắt đầu thi → Console chỉnh deadline phần Reading còn ~30 giây (hoặc đợi hết giờ thật)<br>2) Không bấm gì, chờ hết giờ<br>3) Quan sát | Hết giờ → bài **tự nộp**, màn kết quả hiện đủ đáp án đã chọn, không mất dữ liệu, có ghi attempt exam (domain/exam.js:908-920) | | |
| QA-REG-06 | Phòng thi: "Huỷ lần thi này" xoá examRun sau confirm nguy hiểm | P1 | Đang có examRun dở (QA-REG-04) | D3 | 1) F5 → tại resumeNotice bấm **Huỷ lần thi này**<br>2) Đọc confirm → bấm nút đỏ **Huỷ lần thi**<br>3) Kiểm tra store `examRun` | Confirm: **"Huỷ lần thi này?"** + "Các câu đã trả lời trong lần thi này sẽ bị bỏ, không lưu kết quả." + nút đỏ; sau đồng ý: `examRun` bị xoá, không attempt nào được lưu, intro thi hiện lại như mới | | |
| QA-REG-07 | Dictation: nghe/chép/kiểm tra/lưu tiến độ không hồi quy | P1 | — | D4 | 1) Mở `#/dictation/<id>` → bắt đầu<br>2) Bấm **Nghe lại** (phím Tab) → gõ câu 1 → **Enter** kiểm tra<br>3) Quan sát tô đúng/sai → **Câu tiếp**<br>4) Thoát giữa chừng bằng nút X (aria-label "Thoát lượt chép") → mở lại bài | Câu 1 được tô từng từ đúng/sai; tiến độ lưu ngay; "Câu tiếp" sang câu 2; mở lại bài thấy tiến độ còn; nếu chặn tệp audio, toast lỗi audio của dictation vẫn hiện như trước — không hồi quy | | |
| QA-REG-08 | Mistake Drill trọn luồng: fixedAt không phá drillStreak và tổng kết | P1 | — | D7 | 1) `#/mistakes` → bấm **Ôn xoáy 5 lỗi**<br>2) Làm 5 câu (đúng 4, sai 1) → **Xem tổng kết**<br>3) Bấm **Về Sổ lỗi sai**<br>4) Kiểm tra chip/trạng thái từng lỗi | Tổng kết hiện đúng 4 đúng/1 sai; lỗi đúng lần 1 trong ngày có chip **"Đúng 1/2 ngày"** (drillStreak=1, chưa fixed); lỗi sai bị đặt lại streak; lỗi đạt streak 2 ngày → **"Đã sửa"** + fixedAt; badge số lỗi chưa sửa giảm đúng | | |
| QA-REG-09 | Khôi phục đề từ thùng rác giữ nguyên trạng | P1 | Server mode | D5, D6 | 1) Xoá đề (qua confirm) → banner → bấm **Khôi phục**<br>2) Mở đề vừa khôi phục → kiểm tra câu hỏi/mốc<br>3) Mở `#/sw?tab=attempts` | Đề trở lại danh sách với đủ câu hỏi/mốc như trước khi xoá; các bài đã làm của đề vẫn còn trong "Bài đã làm" (không bị xoá theo đề) | | |
| QA-REG-10 | "Tách đề" video: nút disabled khi đang tách, trạng thái rõ | P2 | Server mode | D5 (đề video Ổn) | 1) Tại đề video bấm **Tách đề**<br>2) Ngay lúc đang tách quan sát nút + ô trạng thái<br>3) Chờ xong → quan sát | Trong lúc tách nút **Tách đề** bị disabled; ô trạng thái hiện **"Đang tách"**; xong xuôi đề con xuất hiện trong thư viện, trạng thái đổi **"Ổn"** | | |
| QA-REG-11 | Writing: autosave 5 giây, khôi phục nháp sau F5, nộp bài xoá nháp câu đã nộp | P1 | Server mode | D5 | 1) Mở `#/sw/writing/<id>/practice` → gõ bài vào textarea<br>2) Chờ ≤ 5 giây → đọc vùng `[data-sw-wr-save-state]`<br>3) Bấm **F5** → mở lại cùng URL<br>4) Bấm **Khôi phục bản nháp cục bộ gần nhất (…)**<br>5) Làm tới câu cuối → bấm **Nộp bài Writing** → confirm **Nộp bài** | Bước 2: save state hiện **"Đã lưu nháp"**; bước 4: nội dung khôi phục đúng y nguyên; bước 5: confirm **"Nộp bài Writing?"** → nộp thành công; nháp localStorage của các câu vừa nộp bị xoá, nháp câu khác (nếu có) vẫn giữ | | |
| QA-REG-12 | Writing strict mode: chặn phím tắt nhưng toolbar vẫn dùng được | P2 | Server mode | D5 | 1) Tick **"Chế độ Thi thật (tắt Ctrl+C/V/Z…)"**<br>2) Thử **Ctrl+V**, **Ctrl+C**, **Ctrl+Z**, **Ctrl+A** và chuột phải trong textarea<br>3) Dùng thanh công cụ Copy/Cut/Paste/Undo/Redo trên màn hình<br>4) Bỏ tick → thử Ctrl+V lại | Bước 2: các phím tắt và context menu bị chặn, spellcheck tắt; bước 3: các nút toolbar vẫn thao tác được trên văn bản; bước 4: paste bằng Ctrl+V hoạt động trở lại | | |
| QA-REG-13 | Review Speaking: poll 3 giây khi đang phân tích, tự cập nhật không cần F5 | P1 | Phiên có queue đang chạy | D6 | 1) Mở `#/sw/review/<id>` lúc chip **"Đang phân tích…"** đang hiện<br>2) Mở tab Network quan sát request lặp lại<br>3) Chờ phân tích xong | Request lặp lại ~**3 giây/lần** khi queue còn running/queued (sw-review.js:815-817); khi xong chip đổi sang trạng thái cuối, điểm/phân tích tự hiện — không cần tải lại trang | | |
| QA-REG-14 | Content-sync không dọn bài đang có quizRun | P1 | D1 đang có quizRun dở; sửa được `data/content.js` | D1 | 1) Tạo lượt dở ở quiz D1 (bài có `quizRun`, status todo)<br>2) Sửa nội dung bài D1 trong `data/content.js` (đổi hash)<br>3) Bấm **F5** (boot tự chạy syncContent — app.js:281)<br>4) Kiểm tra bài D1 còn trong store + `quizRun` còn<br>5) Đối chứng với 1 bài todo sạch khác | Bài D1 **không** bị dọn dù nội dung đổi và status todo (content-sync.js:351 bảo vệ quizRun); callout "Bạn có lượt làm dở" vẫn hiện khi mở bài; bài todo sạch khác (không quizRun/examRun/attempts) cùng đợt sync vẫn bị dọn như trước | | |

### Suite 3 — Persona: 6 persona từ báo cáo Phase 1, mỗi persona 3–5 case chạy qua các fix mới (26 case)

#### Persona A — Cô Lan, 52 tuổi, mới ôn TOEIC, không rành máy tính (4 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-A-01 | Xoá nhầm đề: hộp hỏi dễ hiểu, huỷ được (kiểm chứng P0-2; kịch bản A-3 cũ) | P0 | Server mode | D5 | 1) Cô bấm **Xoá đề** tại 1 đề<br>2) Đọc hộp hỏi → bấm **Huỷ**<br>3) Kiểm tra lại đề | Hộp hỏi tiếng Việt rõ ràng, nêu tên đề và "khôi phục được trong 7 ngày", nút **Huỷ** nằm cạnh nút đỏ; bấm Huỷ → đề còn nguyên, không có gì bị xoá. Kịch bản A-3 của Phase 1 nay **Đạt** | | |
| QA-A-02 | Đóng tab giữa quiz, mở lại còn lượt dở (kiểm chứng P0-1; kịch bản B-1/F-3 cũ) | P0 | file:// hoặc server | D1 | 1) Cô làm dở 3 câu quiz rồi **đóng tab** (không bấm gì)<br>2) Mở lại app → vào lại bài quiz<br>3) Bấm nút xanh **Tiếp tục lượt dở** | Thấy dòng chữ **"Bạn có lượt làm dở … đã trả lời 3/5 câu"** với nút xanh **Tiếp tục lượt dở** dễ bấm; bấm vào → đúng câu đang làm dở, các đáp án đã chọn còn nguyên | | |
| QA-A-03 | Banner khôi phục bản ghi nói dễ hiểu (kiểm chứng P0-3) *(test tay — mic)* | P0 | Server mode + mic | D5 | 1) Cô ghi Speaking, giữa chừng máy treo phải khởi động lại<br>2) Mở lại app → vào lại phòng luyện<br>3) Đọc banner → bấm **Tải lên lại N bản ghi** | Banner tiêu đề rõ **"Có N bản ghi nói chưa tải lên"**, giải thích "được lưu tạm trên máy từ lượt trước", nút xanh **Tải lên lại N bản ghi**; bấm → toast xanh "Đã tải lên lại N bản ghi nói. Mở bài làm để xem." | | |
| QA-A-04 | Audio hỏng có chữ đỏ giải thích (kiểm chứng P1-5) | P1 | D1 có câu nghe bị chặn tệp | D1 | 1) Cô mở câu nghe có tệp hỏng<br>2) Bấm nút nghe không thấy tiếng<br>3) Quan sát | Cạnh nút nghe có dòng chữ đỏ giải thích **"Không tải được tệp âm thanh. Kiểm tra tệp đính kèm của bài hoặc thử lại sau."** — cô biết vì sao im lặng thay vì nút chết không giải thích; vẫn chọn đáp án làm bài được | | |

#### Persona B — Minh, 27 tuổi, đi làm, học 20–30 phút/ngày trên điện thoại (4 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-B-01 | Quiz dở trên điện thoại: khoá máy/mở lại còn lượt (kiểm chứng P0-1) *(test tay — mobile)* | P0 | Mobile thật hoặc DevTools 375px | D1 | 1) Trên điện thoại mở quiz làm 5/20 câu<br>2) Khoá màn hình / đóng tab trình duyệt<br>3) Mở lại app → vào bài → bấm **Tiếp tục lượt dở** | Đúng câu thứ 6 hiện ra, 5 đáp án trước còn nguyên; callout ghi "đã trả lời 5/20 câu" | | |
| QA-B-02 | q-nav bấm được bằng ngón tay (kiểm chứng P1-6) *(test tay — mobile)* | P1 | Mobile 375px | D1 | 1) Đang làm quiz trên điện thoại<br>2) Dùng ngón tay bấm các q-dot nhảy câu tới lui<br>3) Quan sát kích thước và độ chính xác | q-dot đủ lớn (36px) dễ bấm, nhảy đúng câu, không bấm nhầm ô bên; câu đã chấm hiện lại phản hồi | | |
| QA-B-03 | Audio lỗi trên mobile không che nội dung (kiểm chứng P1-5) | P1 | Mobile 375px; audio bị chặn | D1 | 1) Mở câu nghe hỏng trên điện thoại<br>2) Quan sát bố cục | Dòng chữ đỏ `.audio-err` hiện gọn cạnh nút nghe, **không che** đáp án hay nút **Kiểm tra**; cuộn trang bình thường | | |
| QA-B-04 | Mất mạng tra từ MW trên mobile (kiểm chứng P1-7) *(test tay — mobile)* | P1 | Mobile; tắt wifi/4G | D1 | 1) Tắt mạng thiết bị<br>2) Bôi đen từ → bấm nút nổi MW<br>3) Bật mạng lại → thử lần nữa | Toast "Đang không có kết nối mạng — tra Merriam-Webster cần Internet…" hiện, không mở tab chết; bật mạng lại tra được bình thường | | |

#### Persona C — Đạt, 22 tuổi, luyện thi nghiêm túc mục tiêu 750+, dùng bàn phím (4 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-C-01 | Toàn bộ quiz bằng bàn phím kể cả resume (kiểm chứng P0-1 + P1-6) | P0 | Không dùng chuột | D1 | 1) Mở quiz bằng URL → **Tab** tới **Bắt đầu** → **Enter**<br>2) Dùng **A–D/1–4** chọn, **S** bật "chắc chắn", **Enter** kiểm tra/câu tiếp<br>3) **Tab** tới q-nav → **Enter** nhảy câu<br>4) Bấm **F5** → **Tab** tới **Tiếp tục lượt dở** → **Enter** | Mọi thao tác tới được bằng bàn phím; sau F5 resume bằng Enter mở đúng câu dở; focus sau resume nằm ở vùng câu hỏi hợp lý | | |
| QA-C-02 | Chuyển tab `#/sw` nhanh bằng Home/End (kiểm chứng P1-11) | P1 | Server mode | D5 | 1) Mở `#/sw` → **Tab** vào tablist<br>2) Bấm **End**<br>3) Bấm **Home** | End nhảy thẳng tới **"Cấu trúc chuẩn TOEIC"**, Home về **"Thư viện & Thêm đề"**; không cần bấm Arrow nhiều lần; kịch bản D-5 cũ nay **Đạt** | | |
| QA-C-03 | askRedo thao tác thuần bàn phím (kiểm chứng P1-1) *(test tay — mic)* | P1 | Mic rút giữa câu | D5 | 1) Kích hoạt askRedo<br>2) Dùng **Tab/Shift+Tab** di chuyển giữa 2 nút → **Enter** chọn<br>3) Lần khác: mở hộp rồi bấm **Esc** | Focus bị giữ trong hộp; Enter trên **Làm lại câu này** ghi lại câu; Esc giữ bản ghi và phiên tiếp tục — không thao tác nào cần chuột | | |
| QA-C-04 | fixedAt giúp Đạt biết lỗi vừa sửa khi nào (kiểm chứng P1-10) | P1 | D7 có lỗi đã sửa | D7 | 1) Mở `#/mistakes?view=fixed`<br>2) Hover/focus các chip **Đã sửa**<br>3) Đối chiếu ngày sửa với trí nhớ ôn tập | Tooltip từng chip hiện **"Đã sửa ngày dd/mm/yyyy"** đúng ngày đã sửa; phân biệt được lỗi vừa sửa gần đây vs lỗi sửa từ lâu để ưu tiên ôn | | |

#### Persona D — Người dùng trình đọc màn hình (NVDA) (5 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-D-01 | Mic pill được đọc tự động (kiểm chứng P1-4; kịch bản D-2 cũ) *(test tay — NVDA)* | P1 | NVDA bật | D5 | 1) Vào phòng luyện Speaking<br>2) Kiểm tra mic → bắt đầu → chờ lượt thu âm | NVDA **tự đọc** "Mic sẵn sàng" rồi "Đang thu âm" khi trạng thái đổi, không cần di chuyển con trỏ. Kịch bản D-2 cũ nay **Đạt** | | |
| QA-D-02 | askRedo là dialog modal đúng chuẩn (kiểm chứng P1-1; kịch bản D-3 cũ) *(test tay — NVDA + mic)* | P1 | NVDA bật | D5 | 1) Kích hoạt askRedo<br>2) Nghe NVDA thông báo<br>3) Bấm **Tab** vài lần → bấm **Esc** | NVDA thông báo dialog kèm tiêu đề "Bản ghi câu Q có vấn đề" và mô tả; focus không thoát ra ngoài; Esc đóng hộp. Kịch bản D-3 cũ nay **Đạt** | | |
| QA-D-03 | q-nav đọc được trạng thái từng câu (kiểm chứng P1-6) *(test tay — NVDA)* | P1 | NVDA bật | D1 | 1) Đang làm quiz → di chuyển NVDA tới q-nav<br>2) Đọc lần lượt các q-dot | NVDA đọc dạng **"Câu 1: đúng, button"**, **"Câu 2: sai, button"**, kèm "current" ở câu đang mở (aria-current) | | |
| QA-D-04 | Lỗi audio được đọc ngay khi xuất hiện (kiểm chứng P1-5) *(test tay — NVDA)* | P1 | NVDA bật; audio bị chặn | D1 | 1) Vào câu có audio hỏng<br>2) Lắng nghe | Ngay khi dòng `.audio-err` xuất hiện, NVDA **đọc nội dung lỗi** (`role="alert"`) mà không cần thao tác thêm | | |
| QA-D-05 | Tabs Home/End với NVDA (kiểm chứng P1-11; kịch bản D-5 cũ) *(test tay — NVDA)* | P1 | NVDA bật; server mode | D5 | 1) Focus tablist `#/sw`<br>2) Bấm **End** → nghe<br>3) Bấm **Home** → nghe | NVDA đọc tên tab mới được chọn kèm "selected"; Home/End chuyển đúng tab đầu/cuối. Kịch bản D-5 cũ nay **Đạt** | | |

#### Persona E — Người mở app bằng `file://`, chưa cài bộ máy Nói & Viết (4 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-E-01 | file:// mở phòng Speaking: màn offline riêng, code khôi phục mới không gây lỗi JS (kiểm chứng P0-3 trên file://) | P1 | Mở bằng nhấp đúp `index.html`, chưa cài engine | D5 (chỉ cần URL) | 1) Trên file:// mở `#/sw/speaking/<id>`<br>2) Quan sát màn hình<br>3) Console kiểm tra lỗi JS | Màn offline riêng + hướng dẫn mở bằng Nhip.cmd hiện như trước; **không** có lỗi JS mới từ khối IndexedDB recovery (đã guard `typeof indexedDB` + catch — sw-speaking-practice.js:169-171, :378) | | |
| QA-E-02 | file://: quizRun lưu localStorage, F5 resume được offline (kiểm chứng P0-1) | P0 | file:// | D1 | 1) Trên file:// làm dở quiz 2 câu<br>2) Bấm **F5** → mở lại bài → bấm **Tiếp tục lượt dở** | Resume hoạt động đúng như server mode vì store file:// dùng localStorage; đáp án còn nguyên | | |
| QA-E-03 | file://: tra từ MW khi offline (kiểm chứng P1-7; kịch bản E-3 cũ) | P1 | file://, máy không mạng | D1 | 1) Bôi đen từ → bấm nút MW | Toast "cần mạng" hiện thay vì cửa sổ chết. Kịch bản E-3 cũ nay **Đạt** | | |
| QA-E-04 | file://: fixedAt ghi vào store local (kiểm chứng P1-10) | P1 | file:// | D7 | 1) `#/mistakes` → bấm **Đã làm lại đúng** tại 1 lỗi<br>2) Hover chip → bấm **F5** → kiểm tra lại | Chip **Đã sửa** + tooltip ngày đúng; sau F5 trạng thái và fixedAt vẫn còn (lưu localStorage) | | |

#### Persona F — Người hay gặp sự cố (mất mạng, đóng tab, mở 2 tab) (5 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-F-01 | Mất mạng khi upload Speaking → F5 → khôi phục (kiểm chứng P0-3; kịch bản F-1 cũ) *(test tay — mic)* | P0 | Server mode | D5 | 1) Ghi câu Speaking → **tắt mạng** đúng lúc upload<br>2) Bấm **Thử tải lại** 1 lần vẫn lỗi<br>3) Bấm **F5** → mở lại phòng → bật mạng → bấm **Tải lên lại N bản ghi** | Màn lỗi hướng dẫn mới **"Bản ghi đã được lưu tạm trên máy — tải lại trang cũng không mất"**; sau F5 banner khôi phục hiện; tải lên lại thành công, toast ok. Kịch bản F-1 cũ nay **Đạt** | | |
| QA-F-02 | 2 tab Writing cùng sửa: có cảnh báo trước khi ghi đè (kiểm chứng P1-8; kịch bản F-4 cũ) | P1 | 2 tab cùng đề Writing | D5 | 1) Tab A gõ bài đang dirty<br>2) Tab B gõ nội dung khác → chờ autosave<br>3) Tab A quan sát toast → tiếp tục gõ → nộp bài ở tab A<br>4) Kiểm tra tab B | Tab A nhận **toast cảnh báo ghi đè**; sau nộp ở A, tab B **không mất nháp im lặng** — nháp cục bộ tab B vẫn còn để hợp nhất tay. Lưu ý: đây mới là cảnh báo, chưa gộp tự động (xem mục C) | | |
| QA-F-03 | Chấm bài lúc mất mạng: khối chấm báo lỗi trong khối (kiểm chứng P1-2; kịch bản F-5 cũ) | P1 | Phiên review có sẵn | D6 | 1) Mở review → tắt mạng/bộ máy → **F5**<br>2) Quan sát khối chấm tự động + dòng Claude Desktop<br>3) Bật mạng → **F5** | Khối chấm hiện chữ đỏ giải thích **trong khối** (không biến mất); dòng Desktop hiện lỗi thay vì trống; bật mạng lại → F5 → mọi thứ bình thường. Kịch bản F-5 cũ nay **Đạt** | | |
| QA-F-04 | Kill tab giữa quiz: mở lại không mất dữ liệu (kiểm chứng P0-1; kịch bản F-3 cũ) | P0 | — | D1 | 1) Làm dở quiz 4 câu<br>2) **Kill hẳn tab** (không qua nút Thoát)<br>3) Mở lại app → vào bài | Callout **"Bạn có lượt làm dở … 4/5 câu"** hiện; **Tiếp tục lượt dở** khôi phục đúng. Kịch bản F-3 cũ nay **Đạt**. Lưu ý: trình duyệt **không còn** hỏi beforeunload khi đóng tab (đã gỡ có chủ đích theo fix) | | |
| QA-F-05 | Engine chết giữa chừng: tab "Bài đã làm" báo lỗi điểm (kiểm chứng P1-3) | P1 | Server mode | D6 | 1) Mở `#/sw?tab=attempts` lúc engine đang sống<br>2) Tắt engine → đổi bộ lọc để danh sách vẽ lại<br>3) Quan sát toast | Toast lỗi **"Không đọc được điểm của N lượt…"** hiện **1 lần**; không im lặng như trước; bật engine + F5 → điểm hiện đủ | | |

### Suite 4 — Ma trận môi trường (8 case)

| ID | Tên case | Ưu tiên | Điều kiện tiên quyết | Dữ liệu test | Các bước | Kết quả mong đợi | Kết quả thực tế | Đạt/Trượt |
|---|---|---|---|---|---|---|---|---|
| QA-ENV-01 | Chạy QA-P0-1-01 trên **cả hai** môi trường: file:// và server (Nhip.cmd) | P0 | Cả 2 cách mở app | D1 | 1) Chạy các bước QA-P0-1-01 trên file://<br>2) Lặp lại y nguyên trên `http://127.0.0.1:5180` | Cả 2 môi trường: callout lượt dở hiện sau F5, resume đúng câu, đáp án còn nguyên (store file:// = localStorage; server = SQLite `du-lieu/nhip.db`) | | |
| QA-ENV-02 | Theme sáng/tối: `.audio-err` và q-dot đủ tương phản | P2 | D1 có audio hỏng | D1 | 1) Chạy QA-P1-5-01 ở theme **sáng**<br>2) Đổi theme **tối** (Cài đặt) → lặp lại<br>3) Với QA-P1-6-01: quan sát màu q-dot is-ok/is-bad/is-current ở cả 2 theme | Chữ đỏ `.audio-err` đọc được trên cả 2 nền; q-dot đúng/sai/đang mở phân biệt được bằng màu **và** aria-label ở cả 2 theme | | |
| QA-ENV-03 | Viewport 375px: callout lượt dở, q-nav, audio-err, banner khôi phục không vỡ bố cục | P2 | DevTools 375×667 | D1, D5 | 1) Ở 375px mở intro quiz có lượt dở<br>2) Vào câu hỏi có audio lỗi<br>3) Mở phòng Speaking có banner khôi phục | 2 nút **Tiếp tục lượt dở**/**Bỏ lượt dở** xuống dòng gọn (row-wrap), không tràn; q-nav không bị cắt; banner khôi phục đọc được, nút bấm đủ lớn | | |
| QA-ENV-04 | Chỉ bàn phím: chạy QA-C-01 + QA-P1-11-01 + QA-P1-1-02 trên máy không chuột | P1 | Rút chuột khỏi máy | D1, D5 | 1) Thực hiện toàn bộ các case trên chỉ bằng bàn phím | Mọi bước hoàn thành được; không bước nào đòi chuột; focus luôn nhìn thấy được (focus ring) | | |
| QA-ENV-05 | NVDA: chạy trọn bộ QA-D-01…QA-D-05 | P1 | NVDA cài sẵn | D1, D5 | 1) Chạy lần lượt 5 case persona D với NVDA bật | Cả 5 case Đạt; ghi lại nguyên văn NVDA đọc vào cột Kết quả thực tế để đối chiếu | | |
| QA-ENV-06 | Chế độ riêng tư chặn localStorage: Writing báo "Chưa lưu được", quiz không crash *(test tay)* | P1 | Cửa sổ Ẩn danh chặn site data (hoặc Safari Private) | D1, D5 | 1) Mở Writing practice → gõ bài → chờ 5 giây đọc save state<br>2) Mở quiz trên file:// → làm dở 1 câu → **F5** | Writing: `[data-sw-wr-save-state]` hiện **"Chưa lưu được"** (không im lặng — sw-writing-practice.js:418, :439); quiz: app không crash, làm trong phiên bình thường; sau F5 lượt dở **mất** (localStorage bị chặn) — giới hạn đã biết thuộc P2-14, ghi rõ vào kết quả | | |
| QA-ENV-07 | Chế độ riêng tư chặn IndexedDB: chạy lại QA-P0-3-04 *(test tay)* | P1 | Firefox `dom.indexedDB.enabled=false` | D5 | 1) Chạy y nguyên các bước QA-P0-3-04 | Ghi âm không bị chặn, không crash; sau F5 không có banner (giới hạn đã biết); **không** được ghi "Đạt" nếu trang trắng/lỗi JS | | |
| QA-ENV-08 | Engine dừng/khởi động lại: các trang SW báo trạng thái có chủ đích | P1 | Server mode | D5, D6 | 1) Với engine đang chạy mở `#/sw` → thẻ **"Bộ máy sẵn sàng"**<br>2) Tắt engine → **F5** `#/sw`<br>3) Mở `#/sw?tab=attempts` và 1 trang review<br>4) Bật engine lại → bấm **Kiểm tra lại** | Bước 2: thẻ trạng thái đổi sang trạng thái thiếu/mất bộ máy có hướng dẫn, không trắng trang; bước 3: các thông báo lỗi P1-2/P1-3/P1-9 hiện đúng như case tương ứng; bước 4: thẻ trở lại **"Bộ máy sẵn sàng"** kèm phiên bản | | |

---

## C. Rủi ro còn lại & việc test tay cần thiết

Những gì test tự động **không phủ được** và các khoảng trống QA nhận thấy khi đọc mã — cần test tay hoặc quyết định sản phẩm:

1. **Playwright/UI smoke chưa chạy được trên máy này** vì máy thiếu `engine/.venv` (bộ máy Python). Các case Nói & Viết (P0-2, P0-3, P1-1…P1-4, P1-8, P1-9) hiện mới được kiểm chứng bằng đọc mã + test đơn vị (`tools/tests/sw-library.test.mjs`, `tools/tests/sw-sua-loi-audit.test.mjs`, `tools/tests/mistake-fixedat.test.mjs`). **Bắt buộc chạy tay đủ Suite 1 trên máy có engine trước khi release.**
2. **Banner khôi phục P0-3 chỉ hiện ở phòng luyện Speaking** (`#/sw/speaking/:id`), không hiện ở Thư viện hay trang khác; bản ghi lưu theo khoá `sessionId:q` nên phải mở **đúng phiên** mới thấy. Tester mở sai trang dễ kết luận sai "không có banner".
3. **P1-8 mới chỉ là cảnh báo ghi đè (toast), chưa gộp/xử lý xung đột tự động** — last-write-wins vẫn còn nguyên. Case 2 tab phải chấp nhận hành vi "cảnh báo rồi vẫn ghi đè"; cần quyết định sản phẩm xem có làm merge 3 chiều như trang sửa đề không.
4. **fixedAt của bản ghi lỗi cũ không được backfill tự động** — bản ghi cũ giữ `fixed=true` nhưng `fixedAt=null` tới khi được tick/sửa lại lần đầu (tooltip phân biệt "Đã đánh dấu đã sửa" vs "Đã sửa ngày …"). Biểu đồ Phase 2 dùng fixedAt sẽ **thiếu dữ liệu lịch sử**; lần backfill đầu tiên chỉ đúng cho bản ghi được đụng tới sau fix.
5. **IndexedDB/localStorage bị chặn (chế độ riêng tư): P0-3 không thể khôi phục** — `recovery.put` nuốt lỗi im lặng (`.catch(() => {})`), bản ghi vẫn mất khi F5; P2-14 (quota đầy) cũng chưa sửa. Cần quyết định sản phẩm: có nên cảnh báo người học khi không lưu được bản ghi/nháp không.
6. **Quiz không còn beforeunload** (đã gỡ theo fix P0-1): hành vi "không mất bài" phụ thuộc hoàn toàn vào `quizRun` ghi được vào store. Nếu store ghi lỗi (quota đầy, riêng tư) thì lượt dở **mất im lặng** — chưa có cảnh báo nào cho nhánh này.
7. **Thời gian làm quiz tính cả lúc rời trang**: `quizRun` giữ `startedAt` gốc nên đồng hồ/seconds của attempt cộng cả thời gian đóng tab. Đây là hành vi hiện tại (QA-P0-1-01 ghi nhận), chưa rõ có đúng nghiệp vụ không — cần chủ sản phẩm xác nhận.
8. **Test tay bắt buộc với thiết bị thật**: rút mic USB giữa câu (P1-1, P0-3 — sự kiện `track ended` không giả lập đúng bằng DevTools), NVDA thật (P1-4, suite D — role="status" chỉ kiểm chứng được bằng tai nghe), mobile thật pointer coarse (P1-6-03, suite B).
9. **mw.js chỉ detect offline qua `navigator.onLine`** — mạng "có sóng nhưng không ra Internet" (captive portal, DNS lỗi) vẫn mở cửa sổ chết; chưa có test tự động cho nhánh này.
10. **sw-review poll 8 giây khi analysis lỗi chạy vô hạn** (không giới hạn số lần thử) — nếu endpoint lỗi kéo dài, network log sẽ dày; cần quan sát khi chạy QA-P1-9-01/03 và cân nhắc giới hạn.
11. **askRedo focus-trap chỉ bẫy giữa 2 nút cứng** — nếu sau này thêm nút thứ 3 phải cập nhật bẫy; Esc = "giữ bản ghi" là quyết định ngầm trong mã, cần xác nhận với thiết kế.

---

## Tổng kết

| Suite | Nội dung | Số case |
|---|---|---|
| Suite 1 | Kiểm chứng 14 fix P0/P1 — mỗi fix ≥ 2 case (đường dương + đường âm/biên) | 41 |
| Suite 2 | Hồi quy các luồng lân cận bị chạm (quiz finish/retry/regrade, phòng thi, dictation, drill, thư viện SW, writing, review poll, content-sync) | 14 |
| Suite 3 | 6 persona × case chạy qua fix mới (A×4, B×4, C×4, D×5, E×4, F×5) | 26 |
| Suite 4 | Ma trận môi trường (file:// vs server, sáng/tối, 375px, bàn phím, NVDA, riêng tư) | 8 |
| **Tổng** | | **89** |

Test tự động hiện có để chạy kèm: `node --test tools/tests/mistake-fixedat.test.mjs` (P1-10), `node --test tools/tests/sw-library.test.mjs` (P0-2), `node --test tools/tests/sw-sua-loi-audit.test.mjs` (P0-3).

Ngày lập: 2026-12-20
Phiên bản mã: các fix P0/P1 trong PR này (nền `2aed0f2` + 16 tệp sửa theo `git diff --stat`, 1 tệp test mới `tools/tests/mistake-fixedat.test.mjs`). Khi chạy test, đối chiếu lại `git rev-parse --short HEAD` để đảm bảo đúng phiên bản mã.
