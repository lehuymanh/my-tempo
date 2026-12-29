# Báo cáo QA theo vai (Persona) — Mảng Từ vựng & Tra cứu

- **Sản phẩm:** Nhịp (sổ học TOEIC, web tĩnh offline-first), bản `2.13.0` (worktree từ commit `b131b9a`).
- **Ngày kiểm thử:** 29/12/2026.
- **Môi trường:** Chromium thật (`ms-playwright/chromium-1255`, headless) qua Playwright (Node v26.14.0), máy chủ cục bộ thật `tools/server.mjs --port 5211..5219 --data .tmp/qa-b/du-lieu-*`, và chế độ mở thẳng `file:///.../index.html`.
- **Phạm vi:** Đóng vai 6 người học với trọng tâm mảng **Từ vựng** (tra từ, thêm từ, câu ví dụ, ôn thẻ, Từ điển Hình ảnh) và trả lời 5 câu hỏi định lượng bằng số đo. **Chỉ tìm lỗi, không sửa mã.**
- **Chuẩn đối chiếu:** `huong-dan.html`, `docs/agent/*`, kỳ vọng người dùng thông thường, và hai báo cáo cũ `docs/thu-nghiem/2026-12-16-persona/ket-qua.md` (16/12) và `docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md` (23/12).

---

## 1. Kết luận (5 dòng)

1. **Chưa nên phát hành mảng Từ vựng cho người học phổ thông trên điện thoại và người mới chưa rành máy.** Phát hiện **0 lỗi P0**, **3 lỗi P1**, **10 lỗi P2**, **4 lỗi P3** (tổng 17 mục; trong đó tái phát **TV-1, TV-4, TV-8, TV-9** từ đợt 16/12).
2. **Nền tảng dữ liệu và đồng bộ rất vững:** hai cửa sổ cùng sửa một từ (cùng trường/khác trường/xoá bên kia) đều xử lý đúng, 1.500 từ tải trong **104 ms** và tìm tiếng Việt không dấu mất **502 ms**, chế độ `file://` tra được cả lõi 11.990 từ lẫn kho học tập 100 từ hoàn toàn offline.
3. **Điểm gãy lớn nhất khi dùng thật trên di động (375 px):** ở mặt sau thẻ ôn, **linh vật đè lên nút "Quên"**, **nút nổi tra nhanh `Aa` đè lên nút "Nhớ"**, và ô tra nhanh MW che nút **"Kiểm tra"** trong bài Part 5.
4. **Khoảng trống lớn nhất của từ điển ngoại tuyến:** chỉ **17/40 từ TOEIC thật (42,5%)** có nghĩa tiếng Việt + câu ví dụ song ngữ (do kho học tập mới có 100 từ), **0/6 cụm từ TOEIC** tra được, và một số từ ngoài kho 100 từ trả nghĩa/ví dụ lạc ngữ cảnh (ví dụ `quarterly` hiện *"two coats of arms borne quarterly"*).
5. **Nên sửa trước tiên:** **B-01** (CSV mã ANSI Windows-1258 lưu chữ hỏng), **B-02** (nút nổi & linh vật đè lên nút Quên/Nhớ ở 375 px), **B-03** (thông báo lỗi kỹ thuật khi mất mạng ở chế độ máy chủ), sau đó tới **B-05** (tiêu điểm bàn phím trong `#/review`), **B-06** (thẻ quên báo 100% khả năng nhớ), và **B-08** (giới hạn 15 thẻ mới không báo phần đang chờ).

---

## 2. Kết quả theo từng Persona

| Vai | Kết quả chung | Tóm tắt |
| --- | --- | --- |
| **Lan** (TOEIC ~300, máy trống) | **Lỗi** | Phiên đầu & dữ liệu mẫu tốt, `+ Thẻ` tự tra offline mượt; nhưng từ ngoài kho 100 từ (`quarterly`) chỉ có nghĩa tiếng Anh/ví dụ lạc đề, câu Part 5 để trống ô Ví dụ, Từ điển Hình ảnh trống khó hiểu (**B-04, B-09, B-11**). |
| **Hùng** (thi sau 5 ngày, học dồn) | **Lỗi** | Có nút **"Thử đề mẫu"** tốt (M20 đã hết), chế độ **Thi thật** ẩn sạch tra nhanh, thêm 15 từ bằng **"Lưu & thêm từ khác"** chỉ mất **3,36 s**; nhưng **12 toast xếp chồng che kín màn `#/review`**, và giới hạn 15 thẻ mới/ngày không báo 5 thẻ đang chờ (**B-07, B-08**). |
| **Mai** (375 px cảm ứng, hay bị ngắt) | **Lỗi** | Không tràn ngang, chạm bôi đen hiện `+ Thẻ` và `Aa` không chồng nhau, 4/8 thẻ đã ôn được lưu ngay khi tải lại trang; nhưng **linh vật + nút `Aa` đè thẳng lên nút "Quên"/"Nhớ"**, ô MW che nút "Kiểm tra", và mở lại không có nút "Ôn tiếp" (**B-02, B-10, B-13, B-15**). |
| **Khoa** (chỉ bàn phím + đọc màn hình) | **Lỗi** | `Alt+M`, `Ctrl+K → Thêm từ`, `Tab → Tra từ điển`, di chuyển nút nổi bằng phím mũi tên, và nhãn `aria-label` đều tốt (0 nút/ô thiếu nhãn); nhưng sau khi lật tiêu điểm vào `<article>` (không vào nút chấm) và **sau khi chấm thẻ tiêu điểm rơi hẳn về `<body>`** (**B-05, B-12**). |
| **Long** (1.500 từ, 2 cửa sổ, 300 quá hạn) | **Lỗi** | 1.500 từ mở `#/vocab` **104 ms**, tìm tiếng Việt không dấu `"ke thua dac biet"` **502 ms**, báo trùng rõ ràng, **hai cửa sổ sửa/xoá xử lý xung đột rất tốt**; nhưng **CSV ANSI Windows-1258 lưu thẳng chữ hỏng `\uFFFD`** và tồn 299 quá hạn vẫn không nhắc 400 thẻ mới chờ (**B-01, B-08**). |
| **Minh** (mất mạng & mở `index.html`) | **Lỗi** | Chế độ **`file://`** tra từ (cả lõi lẫn kho học tập), thêm từ, ôn thẻ, lưu `localStorage` đều **Đạt**; `Alt+M` khi `navigator.onLine=false` báo đúng. Nhưng khi **`context.setOffline(true)` ở chế độ máy chủ** (tệp `tu-dien-loi.js` chưa nạp trước) thì hiện lỗi kỹ thuật yêu cầu chạy `node tools/dict-build.mjs` (**B-03**). |

### 2.1. Lan — TOEIC ~300, máy trống, lần đầu mở
- **Ngữ cảnh & việc phải làm:** Đọc đoạn tiếng Anh trong bài, gặp từ lạ, tra nghĩa, lưu từ kèm câu, rồi ôn từ đó.
- **Các bước đã làm:**
  1. Mở `http://127.0.0.1:5211/` (dữ liệu trống). Trang chủ hiển thị gọn: `Bắt đầu (khoảng 5 phút)` và `Xem thử với dữ liệu mẫu`. Ảnh: `.tmp/qa-b/anh/lan-01-empty-home.png`.
  2. Mở `#/vocab`, bấm **Bộ từ theo sách** và mở `#/visual-dict`: cả hai đều trống, không còn bộ từ gốc 400 từ có sẵn; `#/visual-dict` vẫn hiện `"4800 Visual TOEIC Words (Việt hoá tiếng Hàn theo ngữ cảnh)"` và `"Nhập gói sách…"`; hộp Bộ từ theo sách lộ đường dẫn `tai-lieu/visual-toeic/` 2 lần và dùng chữ `Stage`. Ảnh: `.tmp/qa-b/anh/lan-02-empty-vocab.png`, `lan-03-empty-visual-dict.png`, `lan-04-vocab-packs-empty.png`.
  3. Quay về trang chủ, bấm **Xem thử với dữ liệu mẫu** (tạo 11 buổi học, 32 từ, 10 bài tập + Đề mẫu ngắn Reading 15 câu). Vào `#/quiz/<id>` (Part 5, 8 câu), bấm **Bắt đầu**.
  4. Bôi đen `"quarterly"` trong câu `"The quarterly report must be submitted ___ Friday at 5 p.m."`, bấm **`+ Thẻ`**. Form tự động mở và tự chạy `Tra từ điển` offline (`autoDictOpened: true`).
  5. Kiểm tra kết quả tra `"quarterly"`: không có nghĩa tiếng Việt, ghi *"Từ này chưa có nghĩa tiếng Việt và ví dụ chuẩn TOEIC; 100 từ đã có, đang mở rộng"*, ô **Ví dụ bị trống** (`""`), nghĩa số 3 là thuật ngữ huy hiệu học (`"in diagonally opposed quarters of an escutcheon"`), ví dụ số 1 là **`"two coats of arms borne quarterly"`**. Ảnh: `.tmp/qa-b/anh/lan-07-sel-card-form.png`, `lan-08-dict-quarterly.png`.
  6. Tự gõ nghĩa `"hàng quý"`, bấm **Thêm từ**, vào `#/review`: thấy `"quarterly"` đã nằm trong hàng đợi hôm nay (`due: 6, fresh: 3`). Thử thêm từ `"accommodate"` thì kho học tập TOEIC hiện rất rõ nghĩa Việt, ví dụ song ngữ, cụm từ. Ảnh: `.tmp/qa-b/anh/lan-09-dict-accommodate.png`.
- **Kết quả từng việc:** Mở lần đầu & nạp mẫu (**Đạt**) · Tìm câu tiếng Anh (**Đạt**) · Tra nghĩa tiếng Việt offline cho từ lạ `quarterly` (**Lỗi** — B-11) · Lưu từ kèm câu từ câu hỏi Part 5 (**Lỗi** — B-04) · Thấy từ đã lưu trong `#/review` (**Đạt**) · Khám phá Từ điển Hình ảnh / Bộ từ theo sách (**Lỗi** — B-09).
- **Chỗ vướng:** Không có bộ 400 từ mẫu như trước nên người mới không rành máy chỉ thấy từ vựng nếu bấm "Xem thử với dữ liệu mẫu". Với từ chưa nằm trong 100 từ học tập, Lan (TOEIC 300) gặp định nghĩa tiếng Anh khó hiểu hơn cả từ đang tra.

### 2.2. Hùng — Thi sau 5 ngày, có đề mẫu, học dồn 3 tiếng
- **Ngữ cảnh & việc phải làm:** Làm đề mẫu, lưu 15 từ lạ nhanh nhất có thể, ôn dồn ngay trong tối.
- **Các bước đã làm:**
  1. Mở `#/practice` trên máy trống: thấy ngay nút **`Thử đề mẫu`** (lỗi M20 cũ đã hết). Ảnh: `.tmp/qa-b/anh/hung-v2-empty-practice.png`.
  2. Vào phòng thi ở chế độ **Thi thật**: nút nổi `Aa`, biểu tượng bôi đen, `+ Thẻ`, và phím `Alt+M` đều bị ẩn/chặn đúng quy định. Ảnh: `.tmp/qa-b/anh/hung-real-inside.png`. Chuyển sang chế độ **Luyện**: nút nổi `Aa` hiện lại đúng quy định. Ảnh: `.tmp/qa-b/anh/hung-luyen-inside.png`.
  3. Lưu 15 từ lạ bằng nút **Lưu & thêm từ khác** ở `#/vocab`: hoàn tất trong **3.357 ms** (tự động giữ panel mở, rất nhanh!).
  4. Thêm tiếp 5 từ nữa (tổng 20 từ mới) rồi mở `#/review`: **12 thông báo `.toast` xếp chồng thành cột dọc** ở giữa trang che kín biểu đồ và nút **"Bắt đầu ôn"** (`hung-v2-review-20new.png`). Màn hình chỉ ghi `"15 thẻ mới"`, không nhắc gì đến 5 từ mới còn chờ.
  5. Ôn xong 15 thẻ mới: màn `"Xong lượt ôn"` ghi `"Ngày mai có khoảng 0 thẻ đến hạn"` và chỉ có 2 nút `Về Hôm nay` / `Từ vựng`, **không nhắc 5 thẻ mới đang chờ và không có nút học thêm**. Ảnh: `.tmp/qa-b/anh/hung-v2-done-15.png`.
  6. Ghi chú kiểm tra thêm: sau khi rời `#/review` rồi quay lại, ứng dụng mới hiện dòng chữ `"Đã đạt giới hạn 15 thẻ mới/ngày (5 thẻ đang chờ)"` (khớp `review.js:165`), nhưng vẫn không có nút "Học vượt giới hạn" tại chỗ — người muốn học dồn phải tự vào `Cài đặt → Ôn tập`.
- **Kết quả từng việc:** Tìm và mở đề mẫu (**Đạt**) · Thi thật chặn tra từ (**Đạt**) · Lưu nhanh 15 từ (**Đạt**, nhưng bị **B-07** che màn) · Ôn dồn 20 từ mới trong tối (**Lỗi** — B-08).
- **Chỗ vướng:** Không có chế độ "Học dồn trước ngày thi" ngay trên màn `#/review`; thông báo `Đã thêm "…"` không tự gộp hoặc giới hạn số lượng khi nhập liên tục.

### 2.3. Mai — Đi làm, 10 phút giờ nghỉ, 375×812 px cảm ứng, hay bị ngắt
- **Ngữ cảnh & việc phải làm:** Ôn vài thẻ, bị ngắt, mở lại làm tiếp; tra và lưu một từ bằng cảm ứng.
- **Các bước đã làm:**
  1. Mở ở `viewport: 375×812, hasTouch: true, isMobile: true`. Trang chủ (`mai-01-home-375.png`) và `#/vocab` (`mai-09-vocab-375.png`) không tràn ngang (`scrollW = innerW = 375`), nút nổi `Aa` nằm trên thanh tab bar (`fab.bottom = 733 < tab.top = 745`).
  2. Vào `#/review`, chạm **Bắt đầu ôn**, lật thẻ `scaffolding`: **cả hai nút chấm điểm đều bị đè** ngay cả khi không có toast (`verify-mai-375-clean-overlap.png`):
     - Nút **`Quên`** (`x:16, y:735, w:168, h:69`): bị **linh vật** (`x:33, y:734, w:84, h:84`) đè trực tiếp.
     - Nút **`Nhớ`** (`x:192, y:735, w:168, h:69`): bị **nút nổi `Aa`** (`x:315, y:744, w:48, h:48`) đè trực tiếp.
     - Thẻ cao **`931 px > 812 px`** phải cuộn dọc (một phần do hàng `US` `UK` lặp 2 lần).
  3. Chạm chấm 4 thẻ (thẻ thứ 2 chọn **Quên**), rồi tải lại trang giả lập bị ngắt giữa chừng: **tiến độ không mất** (`due` 6→2, `fresh` 2→2, `todayRv: 4`, `todayAg: 1`). Tuy nhiên mở lại `#/review` **không có nút "Ôn tiếp"** cho lượt dở (`hasContinueBtn: false`), chỉ quay về màn bắt đầu đếm `4`.
  4. Vào `#/quiz/<id>`, chạm bôi đen `"quarterly"`: hai biểu tượng **`+ Thẻ`** (`x:39, y:246, w:80, h:44`) và **`Aa`** (`x:125, y:246, w:44, h:44`) **không chồng nhau** (`overlap: false`), kích thước đủ chạm (`≥ 44 px`). Ảnh: `mai-06-touch-selection-375.png`.
  5. Chạm nút nổi `Aa`: hộp tra nhanh (`343×200 px`, **22,5%** màn hình) mở **che đè ô `"Mình chắc chắn"` và nút `"Kiểm tra"`**. Ảnh: `mai-07-mw-pop-375.png`.
  6. Bôi đen `"submitted"` → chạm **`+ Thẻ`**: form mở vừa khít màn 375 px (`375×812`), tự tra từ điển offline (`submitted → dạng của submit`, kèm câu trích từ bài học của bạn!), lưu thành công (`savedSubmitted: true`). Ảnh: `mai-08-vocab-form-375.png`.
- **Kết quả từng việc:** Bố cục 375 px trang chủ/Từ vựng (**Đạt**) · Chấm thẻ trên 375 px (**Lỗi** — B-02, B-15) · Ngắt giữa chừng rồi làm tiếp (**Đạt** lưu dữ liệu / **Lỗi** thiếu nút "Ôn tiếp" — B-10) · Tra nhanh MW trên 375 px (**Lỗi** — B-13) · Chạm lưu từ bằng `+ Thẻ` (**Đạt**, trừ câu ví dụ trống B-04).

### 2.4. Khoa — Chỉ dùng bàn phím và trình đọc màn hình
- **Ngữ cảnh & việc phải làm:** Tra từ, thêm từ, ôn hết một lượt mà không dùng chuột.
- **Các bước đã làm:**
  1. Tra từ bằng **`Alt+M`**: mở dialog `role="dialog" aria-label="Tra nhanh Merriam-Webster"`, tiêu điểm tự đặt vào ô nhập `"Tra từ tiếng Anh"`; gõ `"agenda"` + `Enter` mở cửa sổ popup `520×720`; `Esc` đóng dialog và trả tiêu điểm về `#app-main`. Di chuyển nút nổi bằng phím mũi tên trái khi đang focus: `x` đổi từ `1314 px` sang `21 px` (**Đạt**).
  2. Thêm từ bằng **`Ctrl+K`** → gõ `"Thêm từ"` → `Enter`: mở panel, tiêu điểm tự đặt vào ô `name="word"`, nhấn `Tab` **1 lần** tới nút **`Tra từ điển`**, nhấn `Enter` mở ngay kết quả học tập TOEIC của `"negotiate"`. Lưu thành công. Quét a11y `#/vocab`: **0 nút thiếu nhãn, 0 ô nhập thiếu label**.
  3. Ôn trọn lượt 9 thẻ bằng bàn phím (`Enter` bắt đầu → `Space` lật → `2` Nhớ):
     - Khi vào lượt (thẻ 1, chưa lật): tiêu điểm ở nút **`Hiện đáp án`**.
     - Khi lật thẻ (cả 9 thẻ): vùng `aria-live="polite"` đọc đúng `"từ: nghĩa"` (tốt!), **nhưng tiêu điểm đặt ở `<article class="flash" tabindex="-1">`**, không vào nút chấm điểm (`gradeBtnFocused: false`, **TV-8**).
     - **Sau khi bấm `2` để sang thẻ 2..9 (chưa lật): tiêu điểm rơi thẳng về `BODY`** (`"BODY# Bỏ qua đến nội dung chính"`) thay vì về nút **`Hiện đáp án`**.
     - Hoàn tất lượt ôn: `aria-live="polite"` đọc `"Xong lượt ôn: 9 thẻ"`.
- **Kết quả từng việc:** Tra từ bằng bàn phím (**Đạt**) · Thêm từ bằng bàn phím (**Đạt**) · Hoàn tất lượt ôn không dùng chuột (**Đạt** về mặt hoàn thành thao tác / **Lỗi** trải nghiệm focus trình đọc màn hình — B-05, B-12).

### 2.5. Long — Dùng 3 tháng, 1.500 từ, mở 2 cửa sổ, ~300 thẻ quá hạn
- **Cách nạp dữ liệu 1.500 từ:** Sinh tất định và nạp trực tiếp qua `TA.store.update` trong trang (dữ liệu gồm **300 thẻ quá hạn**, **800 thẻ vững/tương lai**, **400 thẻ mới**; trong đó có từ cũ `legacycontract` ở 90 ngày trước và `reimburse` ở `v_gen_42`). Lượt đo sạch ở `.tmp/qa-b/du-lieu-long-1500` có đúng `1.500` từ (một lượt chạy trước bị lặp thành `3.000` từ do tái dùng thư mục dữ liệu — cũng cho thấy ở 3.000 từ trang vẫn không sập: tải 101 ms, tìm 538 ms).
- **Các bước đã làm:**
  1. Mở `#/vocab` với **1.500 từ**: vẽ 200 thẻ/trang kèm nút `"Xem thêm"`, tải xong trong **104 ms**.
  2. Tìm từ cũ bằng tiếng Việt không dấu `"ke thua dac biet"`: tìm đúng `legacycontract` trong **502 ms**.
  3. Thêm từ trùng `"reimburse"`: báo ngay dưới ô `"“reimburse” đã có trong sổ (thêm ngày 16/11/2026)."` (`long-02-duplicate-warning.png`); bấm lưu hiện hộp xác nhận rõ ràng `"Quay lại / Vẫn thêm"`.
  4. Thử nhập **CSV mã ANSI Windows-1258** (`win1258.csv`): phần xem trước hiện `qun c ph`, `uong`, nhưng vẫn ghi `"2 từ hợp lệ (2 từ mới)"`, nút **"Thêm vào sổ"** vẫn bật; bấm lưu ghi thẳng **`"qun c ph"`** và **`"uong"`** (`hasFFFD: true`) vào sổ (`long-03-csv-ansi.png`).
  5. **Mở hai cửa sổ A & B cùng lúc** sửa thẻ `"reimburse"`:
     - **Cùng trường Nghĩa:** Cửa sổ A lưu trước; khi B lưu, hiện hộp xung đột rõ ràng: *"Nghĩa: nơi khác đã đổi thành “hoàn trả (sửa ở cửa sổ A)”, bạn đang sửa thành “hoàn tiền (sửa ở cửa sổ B)”."* (`Giữ bản kia` / `Dùng bản của tôi`). Chọn `Giữ bản kia` giữ nguyên bản A (`long-04-two-window-conflict.png`).
     - **Khác trường (A đổi Nghĩa, B đổi Ghi chú):** tự trộn cả hai thay đổi, không mất trường nào (`meaning: "hoàn trả (A đổi nghĩa)", note: "ghi chú từ B"`).
     - **A xoá thẻ khi B đang mở sửa:** B bấm lưu hiện hộp `"Từ này đã bị xoá ở nơi khác … Thêm lại thành từ mới?"` — không ghi đè im lặng, không mất chữ B đang soạn.
  6. **Xử lý núi thẻ quá hạn (~299 thẻ):** `#/review` giới hạn `200/ngày`, hiện nút **`Nhịp nhanh 5 phút (15 thẻ)`** và biểu đồ dự báo 14 ngày (`long-05-review-300-overdue.png`). Tuy nhiên vẫn cộng thêm **`15 thẻ mới`** dù đang tồn 299 thẻ quá hạn và không nhắc `400` thẻ mới còn chờ.
- **Kết quả từng việc:** Tìm từ cũ (**Đạt**) · Thêm từ trùng (**Đạt**) · Sửa/xoá ở 2 cửa sổ (**Đạt**) · Nhập CSV từ Excel tiếng Việt mã ANSI (**Lỗi** — B-01) · Xử lý tồn đọng 300 thẻ (**Đạt một phần**, còn góp ý **B-08**).

### 2.6. Minh — Mạng chập chờn / mất mạng, mở thẳng `index.html`
- **Các bước đã làm:**
  1. **Chế độ máy chủ + `context.setOffline(true)` + chặn mọi URL ngoài `127.0.0.1`:**
     - `Alt+M` (`budget` + `Enter`) được kiểm độc lập khi `navigator.onLine === false`: hiện toast rõ ràng *"Đang không có kết nối mạng — tra Merriam-Webster cần Internet. Khi có mạng trở lại hãy thử lại."* (**Đạt**).
     - Bấm **Tra từ điển** khi `data/tu-dien-loi.js` chưa nạp trước: Chromium chặn cả yêu cầu `127.0.0.1` với `ERR_INTERNET_DISCONNECTED`, Nhịp hiện lỗi kỹ thuật **`"Không tra được từ điển: không tải được data/tu-dien-loi.js: dựng lại bằng lệnh node tools/dict-build.mjs"`** (`minh-01-offline-dict.png`).
     - Thêm từ (`reimburse`) vẫn lưu vào hàng đợi cục bộ (`savedOffline: true`), ôn thẻ vẫn chạy (`offlineReviewOk: true`), có `0` yêu cầu ra ngoài (`externalReqs: []`).
     - Kiểm tra phát âm `TA.ui.speak('budget')` không có Kokoro: trả `{ ok: false, reason: "blocked" }` (do autoplay/môi trường headless chưa tương tác âm thanh; **TV-7** giọng Việt đọc từ Anh vẫn ghi ở mục Chưa chạy).
  2. **Chế độ mở thẳng `file:///.../index.html`:**
     - Nạp thành công **cả `data/tu-dien-loi.js` lẫn `data/tu-dien-hoc-tap.js`** (`coreLoaded: true, learnerLoaded: true`) — tra `"accommodate"` hiện đầy đủ nghĩa tiếng Việt + ví dụ song ngữ, ẩn nút `Tra trực tuyến` đúng quy định (`minh-04-file-dict.png`).
     - Thêm từ, ôn 1 thẻ, tải lại trang: dữ liệu còn nguyên trong `localStorage` (`persistedInFile: true`), `0` yêu cầu ra ngoài.
- **Kết quả từng việc:** Mở thẳng `index.html` tra/thêm/ôn (**Đạt**) · `Alt+M` khi mất mạng (**Đạt**) · Tra từ điển trên máy khi `setOffline(true)` ở chế độ máy chủ chưa kịp nạp lõi (**Lỗi** — B-03).

---

## 3. Trả lời 5 câu hỏi định lượng bằng số đo

### Câu hỏi 1: Từ lúc thấy từ lạ trong bài tới lúc lưu xong thẻ đủ TỪ + NGHĨA TIẾNG VIỆT + CÂU VÍ DỤ

Đo trên bài đang đọc (câu không có chỗ trống `___` để tránh ngoại lệ của `notes.js:315`), đối chiếu hai trường hợp: **(a) Từ nằm trong kho 100 từ học tập** (vd. `accommodate`) và **(b) Từ ngoài kho 100 từ** (vd. `quarterly`, WordNet chỉ có tiếng Anh).

| Đường thao tác | Có lưu được thẻ? | Lần bấm / nhấn phím chính | Ô phải tự gõ | Rời trang đang đọc? | Ghi chú đo thực tế |
| --- | --- | --- | --- | --- | --- |
| **1. Nút nổi tra nhanh (`Aa`)** | **Không trực tiếp** (chỉ mở Merriam-Webster ngoài) | Mở `Aa` (1) → `Tra`/`Enter` (1) → quay lại dùng `+ Thẻ` hoặc `#/vocab` để lưu | Tối thiểu 1 ô từ (+1 ô nghĩa nếu ngoài kho 100 từ) | Mở cửa sổ ngoài `520×720` (vẫn phải quay lại lưu tay) | Popover `.mw-pop` **không có nút lưu vào sổ** (`hasSaveToVocab: false`). |
| **2. Phím tắt `Alt+M`** | **Không trực tiếp** (giống trên) | `Alt+M` (1, tự điền từ đang bôi đen) → `Enter` (1) → quay lại lưu bằng cách khác | 0 ô nếu đã bôi đen (nếu chưa thì 1 ô) | Mở cửa sổ ngoài `520×720` | Nếu chỉ cần tra nghĩa ngoài rồi gõ tay qua `#/vocab` thì tốn thêm toàn bộ bước của đường 5. |
| **3. Biểu tượng khi bôi đen (`Aa`)** | **Không trực tiếp** (giống trên) | Bôi đen (kéo/nhấp đúp) → bấm biểu tượng `Aa` (1) → quay lại lưu bằng cách khác | 0 ô (tự gửi từ đang bôi đen) | Mở cửa sổ ngoài `520×720` | Biểu tượng xuất hiện sau `280 ms` (`mw.js:23`). |
| **4. Nút `+ Thẻ` khi bôi đen** | **Có** (đường ngắn nhất!) | **(a) Trong kho 100 từ:** Bôi đen → bấm `+ Thẻ` (1) → *tự tra offline* → bấm `Dùng nghĩa & VD` (1) → *hộp hỏi đè VD* `Thay` (1) → bấm `Thêm từ` (1) = **4 lần bấm** (3 nếu câu đang đọc giữ nguyên không đè VD). **(b) Ngoài kho 100 từ:** Bôi đen → `+ Thẻ` (1) → gõ nghĩa Việt → `Thêm từ` (1) = **2 lần bấm**. | **(a) 0 ô** · **(b) 1 ô** (nghĩa Việt) | **0 lần** (panel phủ bên phải) | Tự tra offline qua `forms.js:662`. Nếu câu nguồn có `___` (Part 5/6) thì ô Ví dụ bị bỏ trống (**B-04**). |
| **5. Trang Từ vựng (`#/vocab`)** | **Có** | Điều hướng `Kho` (1) → `Thêm từ` (1) → gõ từ → `Tra từ điển` (1) → **(a)** `Dùng nghĩa & VD` (1) / **(b)** gõ nghĩa + tự chép câu VD → `Thêm từ` (1) = **5 lần bấm** (4 nếu không bấm tra) | **(a) 1 ô** (từ) · **(b) 3 ô** (từ, nghĩa Việt, câu VD) | **1 lần** (rời bài đọc sang `#/vocab`, phải quay lại) | Mất ngữ cảnh câu đang đọc trừ khi từ nằm trong `sessionExamples`. |
| **6. Bảng lệnh (`Ctrl+K`)** | **Có** (gián tiếp qua `Thêm từ vựng`) | `Ctrl+K` (1) → gõ `"Thêm từ"` → `Enter` (1) → gõ từ → `Tra từ điển` (1) → **(a)** `Dùng nghĩa & VD` (1) / **(b)** gõ nghĩa + câu VD → `Thêm từ` (1) = **4 lần bấm + 1 tổ hợp phím** | **(a) 1 ô** (từ) · **(b) 3 ô** (từ, nghĩa Việt, câu VD) | **0 lần** (mở panel ngay trên trang đang đọc) | Lệnh `"Tra Merriam-Webster"` cũng có trong `Ctrl+K`, nhưng chỉ mở trang ngoài. |

### Câu hỏi 2: Khảo sát 40 từ TOEIC thật khi tra ngoại tuyến

Nguồn đo: `TA.dict.lookupCore` (`data/tu-dien-loi.js`: **11.990** mục) + `TA.dict.lookupLearner` (`data/tu-dien-hoc-tap.js`: **100** mục) chạy thật trong Chromium.

**Tổng hợp số đếm (n = 40):**

| Chỉ số | Số từ | Tỉ lệ |
| --- | --- | --- |
| Tìm thấy trong ít nhất 1 kho offline | **34 / 40** (`core`: 33, `learner`: 17; `tentative` chỉ có ở `learner`) | 85,0% |
| Có **nghĩa tiếng Việt** sẵn khi tra ngoại tuyến | **17 / 40** | **42,5%** |
| Có **câu ví dụ** (tiếng Anh) | **28 / 40** (17 từ kho học tập + 11 từ chỉ WordNet) | 70,0% |
| Có **bản dịch tiếng Việt** cho câu ví dụ | **17 / 40** | **42,5%** |
| Cụm từ nhiều từ tra được | **0 / 6** | **0,0%** |
| Dạng biến đổi nhận đúng lemma | **8 / 8** (`scheduled` khớp thẳng lemma adj.) | **100,0%** |
| Chọn **nhầm nghĩa hoặc lạc ngữ cảnh/từ loại TOEIC** (ở nghĩa/ví dụ #1 của WordNet, chưa có learner đè lên) | **5 / 40** (`subsidiary`, `submit`/`submitted`, `authorize`, `allocate`, `quarterly`) — *(cộng 3 từ `commute`, `complimentary`, `accommodate` có nghĩa #1 WordNet lệch nhưng đã có kho học tập cứu)* | **12,5%** (lộ ra người dùng) / **20,0%** (nếu tính cả WordNet thô) |

**Danh sách đầy đủ 40 từ và kết quả từng từ:**

| # | Từ / cụm từ | Loại | Core (WordNet) | Kho học tập (VI) | Có nghĩa VI? | Có VD? | VD có dịch VI? | Nhận xét nghĩa / ví dụ / từ loại |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `invoice` | Danh từ | Có (`n, v`) | Có (`n`) | Có | Có | Có | Đạt (`hóa đơn yêu cầu thanh toán`). |
| 2 | `itinerary` | Danh từ | Có (`n`) | Có (`n`) | Có | Có | Có | Đạt (`lịch trình chuyến đi; hành trình`). |
| 3 | `agenda` | Danh từ | Có (`n`) | Không | Không | Không | Không | Chỉ có định nghĩa EN, thiếu VD. |
| 4 | `reimbursement` | Danh từ | Có (`n`) | Không | Không | Có (EN) | Không | Nghĩa & VD EN đúng ngữ cảnh (`travel expenses`). |
| 5 | `warranty` | Danh từ | Có (`n`) | Có (`n`) | Có | Có | Có | Đạt (`giấy bảo hành; chế độ bảo hành`). |
| 6 | `inventory` | Danh từ | Có (`n, v`) | Có (`n`) | Có | Có | Có | Đạt (`hàng tồn kho; bảng kiểm kê hàng hóa`). |
| 7 | `venue` | Danh từ | Có (`n`) | Không | Không | Không | Không | Chỉ có định nghĩa EN, thiếu VD. |
| 8 | `deadline` | Danh từ | Có (`n`) | Có (`n`) | Có | Có | Có | Đạt (`hạn chót; thời hạn cuối cùng`). |
| 9 | `compliance` | Danh từ | Có (`n`) | Không | Không | Không | Không | Chỉ có định nghĩa EN, thiếu VD. |
| 10 | `subsidiary` | Danh từ | Có (`n, adj`) | Không | Không | Không | Không | **Nhầm nghĩa TOEIC #1:** WordNet đặt nghĩa *"an assistant subject to the authority..."* (phụ tá) lên đầu thay vì *"công ty con"*. |
| 11 | `accommodate` | Động từ | Có (`v`) | Có (`v`) | Có | Có | Có | Kho học tập Đạt (*chứa được; bố trí chỗ ở*). *(WordNet #1 hơi lệch: "be agreeable or acceptable to").* |
| 12 | `postpone` | Động từ | Có (`v`) | Có (`v`) | Có | Có | Có | Đạt (`hoãn lại; dời sang lúc khác`). |
| 13 | `implement` | Động từ | Có (`v, n`) | Không | Không | Có (EN) | Không | Nghĩa & VD EN hợp TOEIC (`implement a procedure`). |
| 14 | `negotiate` | Động từ | Có (`v`) | Có (`v`) | Có | Có | Có | Đạt (`đàm phán; thương lượng`). |
| 15 | `submit` | Động từ | Có (`v`) | Không | Không | Có (EN) | Không | **Lệch nghĩa TOEIC #1:** *"refer for judgment or consideration"*; VD phòng xử án (*"the accused is guilty"*). |
| 16 | `expedite` | Động từ | Có (`v`) | Không | Không | Có (EN) | Không | Nghĩa & VD EN đúng (`expedite the process`). |
| 17 | `authorize` | Động từ | Có (`v`) | Không | Không | Có (EN) | Không | **VD #1 lạc đề:** *"The rock star never authorized this slanderous biography"* (VD #2 mới là ký giấy). |
| 18 | `waive` | Động từ | Có (`v`) | Không | Không | Không | Không | Chỉ có định nghĩa EN, thiếu VD. |
| 19 | `commute` | Động từ | Có (`v, n`) | Có (`v`) | Có | Có | Có | Kho học tập Đạt. *(WordNet #1 lệch sang toán học: "exchange positions without a change in value"!).* |
| 20 | `allocate` | Động từ | Có (`v`) | Không | Không | Có (EN) | Không | **VD lạc ngữ cảnh công sở:** *"a loaf of bread"*, *"rations for the camping trip"*. |
| 21 | `mandatory` | Tính từ | Có (`adj, n`) | Có (`adj`) | Có | Có | Có | Đạt (`bắt buộc; theo quy định`). |
| 22 | `eligible` | Tính từ | Có (`adj`) | Có (`adj`) | Có | Có | Có | Đạt (`đủ điều kiện; đủ tư cách hưởng`). |
| 23 | `quarterly` | Tính từ | Có (`adj, n, adv`) | Không | Không | Có (EN) | Không | **Sai/lạc nặng ở adv & VD:** `adv. in diagonally opposed quarters of an escutcheon`; VD #1 **`"two coats of arms borne quarterly"`**. |
| 24 | `complimentary` | Tính từ | Có (`adj`) | Có (`adj`) | Có | Có | Có | Kho học tập Đạt (*miễn phí*). *(WordNet #1 là "conveying a compliment" = khen ngợi).* |
| 25 | `tentative` | Tính từ | **Không** | Có (`adj`) | Có | Có | Có | Đạt trong UI (kho học tập hiển thị tốt dù thiếu ở lõi). |
| 26 | `confidential` | Tính từ | Có (`adj`) | Không | Không | Có (EN) | Không | Nghĩa & VD EN hợp TOEIC. |
| 27 | `in accordance with` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 28 | `out of stock` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 29 | `in advance` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 30 | `on behalf of` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 31 | `be eligible for` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 32 | `take place` | Cụm từ | Không | Không | Không | Không | Không | Không tìm thấy. |
| 33 | `reimbursed` | Biến đổi | `form → reimburse` | Có (`v`) | Có | Có | Có | Đạt (nhận đúng lemma). |
| 34 | `analyses` | Biến đổi | `form → analysis` | Không | Không | Không | Không | Nhận đúng lemma, nhưng không có nghĩa VI và không có VD. |
| 35 | `submitted` | Biến đổi | `form → submit` | Không | Không | Có (EN) | Không | Như `submit` (#15): VD phòng xử án. |
| 36 | `cancelled` | Biến đổi | `form → cancel` | Không | Không | Có (EN) | Không | Nhận đúng lemma Anh-Anh; VD EN phù hợp. |
| 37 | `applicants` | Biến đổi | `form → applicant` | Có (`n`) | Có | Có | Có | Đạt. |
| 38 | `invoices` | Biến đổi | `form → invoice` | Có (`n`) | Có | Có | Có | Đạt. |
| 39 | `scheduled` | Biến đổi | `lemma → scheduled` | Không | Không | Có (EN) | Không | Đạt (khớp tính từ *the scheduled meeting*). |
| 40 | `postponing` | Biến đổi | `form → postpone` | Có (`v`) | Có | Có | Có | Đạt. |

### Câu hỏi 3: Khi bấm tra nhanh thì cái gì mở ra, kích thước, độ che phủ, và đóng lại có về đúng chỗ không?

| Thao tác / Khung nhìn | Cái mở ra | Rộng × Cao (px) | Tỉ lệ che màn hình | Vị trí cuộn sau khi đóng (trước: `350 px`) | Tiêu điểm sau khi đóng |
| --- | --- | --- | --- | --- | --- |
| Nút nổi `Aa` (1366×768) | Popover `.mw-pop` (`role="dialog"`) | **540 × 180** | **9,3%** | `341 px` (lệch nhẹ 9 px do lần bấm đầu cuộn) | Trả về nút `.mw-fab` |
| `Alt+M` (1366×768) | Popover `.mw-pop` (`role="dialog"`) | **540 × 180** | **9,3%** | **`350 px` (chính xác)** | **`#vocab-search` (chính xác)** |
| Nút nổi `Aa` (375×812) | Popover `.mw-pop` | **343 × 200** | **22,5%** | Chưa đo lệch cuộn ở 375 px | **Che nút `Kiểm tra` & ô `Mình chắc chắn`** (`mai-07-mw-pop-375.png`) |
| Bấm `Tra` / `Enter` trong `.mw-pop` | Cửa sổ popup ngoài `nhip-mw` (`merriam-webster.com/dictionary/<word>`) | **520 × 720** (`outer` và `inner` đo thực) | Cửa sổ riêng bên phải màn hình (`left=840, top=58`) | Không đổi trang đang đọc | Tự đóng popover sau khi gửi |
| Biểu tượng bôi đen (375×812) | `.mw-sel` cạnh chữ bôi đen | **44 × 44** (desktop: 32×32) | 0,6% | — | Giữ vùng bôi đen |
| Nút `+ Thẻ` khi bôi đen (375×812) | `.sel-card-btn` cạnh chữ | **80 × 44** (desktop: 68×32) | 1,2% | — | Mở panel thêm từ bên phải (375×812 trên mobile) |

### Câu hỏi 4: Trong 20 thẻ ôn, bao nhiêu lần phải tự nhớ & gõ/chọn, bao nhiêu lần chỉ lật và tự chấm? Chỗ nào dễ gian dối/nhầm?

Đo trên lượt ôn 25 thẻ liên tiếp (`results-q245.json`) và đọc toàn bộ `frontFace()` ở `js/features/review.js:183-216`:

| Loại thẻ / Thiết lập | Phải tự nhớ và gõ/chọn ra đáp án | Chỉ lật thẻ và tự chấm |
| --- | --- | --- |
| Mặc định (`extraCard: 'none'`) — **20 thẻ** | **0 / 20 (0%)** | **20 / 20 (100%)** |
| Kể cả khi bật thẻ thêm (`rev`, `listen`, `cloze`, `forms`) | **0 / 20 (0%)** | **20 / 20 (100%)** |

- **Cơ chế chống nhầm/gian dối đang có (tốt):** phím `2` bị khoá khi chưa lật (`key2BlockedOnFront: true`); bỏ qua `e.detail > 1` (bấm đúp); bỏ qua `e.repeat` khi giữ phím `Enter`/`Space`; có chặn `justFlipped` (`< 350 ms`) cho **click chuột/phím trên nút**.
- **Lỗ hổng tự chấm có thể gian dối hoặc nhầm:**
  1. **Phím `1`/`2` trong `onKey` (`review.js:461-462`) KHÔNG có chặn `justFlipped`:** bấm `Space` rồi `2` liên tiếp trong `< 50 ms` vẫn tự chấm `"Nhớ"` cho cả 20 thẻ đạt `"Nhớ ngay lần đầu: 100%"` trong chưa tới 2 giây.
  2. **Không có nút Hoàn tác (Undo)** nếu bấm nhầm `"Quên"` / `"Nhớ"` (rất dễ xảy ra trên di động 375 px do **B-02**).
  3. Không có kiểm tra gõ chữ hay chọn nghĩa ở bất kỳ chế độ thẻ thêm nào (kể cả `cloze` điền khuyết cũng chỉ tự nhẩm rồi lật).

### Câu hỏi 5: Thẻ quên thì chuyện gì xảy ra?

Đo trực tiếp trên thẻ `scaffolding` (bấm **`Quên`** ở bước `0`, `results-verify.json` + `q5-relearn.png`) và đo 200 lần hàm `TA.srs.reinsertAt(0, 20)`:

| Tiêu chí | Kết quả đo được |
| --- | --- |
| Thời điểm gặp lại trong cùng lượt | Sau **5–10 thẻ khác** (`RELEARN_GAP = [5, 10]`, `srs.js:25`). Đo thực tế 1 lần: quên ở thẻ **#0**, gặp lại ở thẻ **#8** (sau **7** thẻ khác); 200 lần mô phỏng: min `6`, max `11`, trung bình `8,6` (tính theo chỉ số chèn). Nếu hàng đợi còn ít thẻ thì xuất hiện ở cuối lượt. |
| Có được giúp nhớ khác đi không? | **Không.** Mặt trước giống hệt (`scaffolding n. /ˈskæfəldɪŋ/`), mặt sau giống hệt (`giàn giáo`, cùng 1 câu ví dụ, cùng khung Tập phát âm). Chỉ đổi huy hiệu từ trống/Từ mới → **`Học lại`** và 2 nút chấm → **`Vẫn chưa nhớ` (`1`) / `Nhớ rồi` (`2`)**. |
| Điểm bất thường khi gặp lại | Mặt sau dòng trạng thái ghi **`"Khả năng nhớ bây giờ: 100% · 8/10"`** (tăng từ `89% · 7/10` lúc vừa bấm Quên!), dễ gây hiểu lầm (**B-06**). |

---

## 4. Bảng lỗi (xếp nặng trước)

| Mã | Mức | Trạng thái so với 16/12 & 23/12 | Mô tả ngắn | Các bước tái hiện | Thực tế vs Mong đợi | Bằng chứng | Tệp:dòng nghi ngờ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **B-01** | **P1** | **Tái phát TV-1** (16/12) | CSV mã ANSI Windows-1258 (không phải UTF-8) được nhập thẳng thành chữ hỏng `\uFFFD`, không cảnh báo | 1. `#/vocab` → **Nhập nhiều từ / CSV** → tab **CSV / TSV / Anki**.<br>2. Chọn tệp `win1258.csv` (`ansitest1;quán cà phê`, `ansitest2;đường` mã 1 byte).<br>3. Bấm **Thêm vào sổ**. | Thực tế: xem trước `qun c ph`, `uong`, báo *"2 từ hợp lệ"*, nút Thêm bật, lưu `"qun c ph"` (`hasFFFD: true`).<br>Mong đợi: tự giải mã `windows-1258` hoặc cảnh báo/khoá nút yêu cầu lưu lại CSV UTF-8. | `.tmp/qa-b/anh/long-03-csv-ansi.png`, `results-verify.json` (`tv1SavedCorrupted`) | `js/core/utils.js:180-187` (`readFileAsText` mặc định UTF-8); `js/features/shared/forms.js:978-981` |
| **B-02** | **P1** | **Mới** | Trên màn 375×812 px mặt sau thẻ ôn, **linh vật đè lên nút "Quên"** và **nút nổi `Aa` đè lên nút "Nhớ"** | 1. Mở app ở `375×812` cảm ứng, nạp dữ liệu mẫu.<br>2. `#/review` → **Bắt đầu ôn** → **Hiện đáp án**.<br>3. Quan sát 2 nút đáy (kể cả khi không có toast). | Thực tế: `Quên [16,735,168,69]` giao `pet [33,734,84,84]`; `Nhớ [192,735,168,69]` giao `fab [315,744,48,48]`.<br>Mong đợi: chế độ ôn thẻ tập trung nên tạm nấp linh vật và đặt nút `Aa` không chồng nút chấm điểm. | `.tmp/qa-b/anh/verify-mai-375-clean-overlap.png`, `mai-04-review-back-375.png`, `results-verify.json` (`maiCleanOverlap`) | `js/features/mw.js:268-281` (ẩn `#tabbar` ở chế độ tập trung khiến `bottom` hạ về `20px`); `js/features/linh-vat.js:18` (nghi ngờ — chưa đọc phần né nút ở 375 px) |
| **B-03** | **P1** | **Mới** | Mất mạng hẳn ở chế độ máy chủ (`setOffline(true)`) trước khi nạp lõi từ điển: hiện lỗi kỹ thuật bảo người học chạy lệnh dev | 1. Mở máy chủ, chưa mở hộp `Tra từ điển` lần nào.<br>2. Bật `context.setOffline(true)`.<br>3. `#/vocab` → **Thêm từ** → gõ từ → **Tra từ điển**. | Thực tế: toast *"Không tra được từ điển: không tải được data/tu-dien-loi.js: dựng lại bằng lệnh node tools/dict-build.mjs"*.<br>Mong đợi: báo ngắn bằng lời thường (vd. mất kết nối hoặc tệp chưa sẵn sàng), không chỉ lệnh `node tools/...`. | `.tmp/qa-b/anh/minh-01-offline-dict.png`, `results-long-minh.json` | `js/domain/dict.js:50` (xác nhận); nguyên nhân Chromium chặn `127.0.0.1` khi `setOffline(true)` |
| **B-04** | **P2** | **Mới** (liên quan M35) | Bấm `+ Thẻ` trên câu hỏi Part 5 có `___` để trống ô **Ví dụ** mà không có lời giải thích | 1. Vào bài tập Part 5 mẫu (`The quarterly report must be submitted ___ Friday at 5 p.m.`).<br>2. Bôi đen `"quarterly"` → bấm **`+ Thẻ`**. | Thực tế: ô Ví dụ trống trơn (`""`), người học tưởng mất ngữ cảnh.<br>Mong đợi: giữ luật tránh lộ câu khuyết, nhưng hiện ghi chú ngắn *"Đã bỏ câu khuyết (___) làm ví dụ"*. | `.tmp/qa-b/anh/lan-07-sel-card-form.png`, `results-lan-hung-v2.json` (`quarterlyForm.example`) | `js/domain/notes.js:315` (xác nhận) |
| **B-05** | **P2** | **Tái phát TV-8 + Mới** | Chỉ dùng bàn phím ở `#/review`: lật thẻ không focus nút chấm; **sau khi chấm xong thẻ 1, tiêu điểm rơi hẳn về `<body>`** ở các thẻ 2..9 | 1. Vào `#/review`, nhấn `Enter` bắt đầu.<br>2. `Space` lật thẻ → xem `activeElement`.<br>3. Nhấn `2` (Nhớ) → xem `activeElement` trên thẻ mới. | Thực tế: sau lật ở `ARTICLE.flash`; sau khi chấm ở `BODY`.<br>Mong đợi: sau khi lật focus nút `Nhớ`; sang thẻ mới focus nút `Hiện đáp án` để không bị mất vị trí với trình đọc màn hình. | `results-mai-khoa.json` (`khoa.reviewKeyboard.reviewLog`), `khoa-01-review-back-focus.png` | `js/features/review.js:277,286` (xác nhận); việc rơi về `BODY` sau `ctx.rerender()` ở `grade()` cần kiểm thêm `router.js` (đoán) |
| **B-06** | **P2** | **Mới** | Thẻ bấm **"Quên"** gặp lại vẫn lặp y hệt (không gợi ý khác) và mặt sau ghi **`Khả năng nhớ bây giờ: 100%`** ngay sau khi vừa quên | 1. `#/review` → bấm **Quên** (`1`) ở thẻ `scaffolding` (`89% · 7/10`).<br>2. Học tiếp tới khi thẻ `Học lại` xuất hiện sau 7 thẻ → lật xem. | Thực tế: nội dung mặt trước/sau giống hệt; nhãn ghi `100% · 8/10`.<br>Mong đợi: có nhắc nhớ khác (vd. chữ cái đầu / tô câu ví dụ) và hiển thị trung thực trạng thái `"Vừa quên · đang học lại"` thay vì `100%`. | `.tmp/qa-b/anh/q5-relearn.png`, `results-verify.json` (`q5Exact`) | `js/features/review.js:258-290` (xác nhận); công thức tính `recall` sau lapse ở `js/domain/srs.js` (đoán) |
| **B-07** | **P2** | **Mới** | Thêm nhanh 15 từ liên tiếp tạo **12 toast đen xếp dọc** che kín biểu đồ và nút **"Bắt đầu ôn"** trên `#/review` | 1. `#/vocab` → **Thêm từ**.<br>2. Thêm liên tiếp 15 từ bằng **Lưu & thêm từ khác**.<br>3. Mở `#/review` ngay. | Thực tế: cột 12 toast xếp chồng giữa màn hình che `Bắt đầu ôn` và `14 ngày tới`.<br>Mong đợi: gộp toast hoặc giới hạn tối đa 2–3 toast cùng lúc. | `.tmp/qa-b/anh/hung-v2-review-20new.png` | `js/core/ui.js` (nghi ngờ — chưa đọc) |
| **B-08** | **P2** | **Tái phát TV-9** (16/12) | `#/review` và màn `"Xong lượt ôn"` không báo số thẻ mới đang chờ vượt giới hạn ngày; không có nút học vượt giới hạn cho người cần học dồn | 1. Thêm 20 từ mới (`dailyNewLimit = 15`) → mở `#/review`.<br>2. Ôn hết 15 thẻ → xem màn xong. *(Cũng gặp ở Long: 299 quá hạn + 400 mới chờ.)* | Thực tế: chỉ ghi `"15 thẻ mới"` rồi `"Ngày mai có khoảng 0 thẻ đến hạn"`, không nhắc 5 thẻ mới còn chờ và không có nút `"Học thêm 5 thẻ mới"`.<br>Mong đợi: báo rõ `(còn 5 chờ, giới hạn 15/ngày)` ngay màn đầu/màn xong kèm lối học thêm nếu muốn. | `.tmp/qa-b/anh/hung-v2-done-15.png`, `long-05-review-300-overdue.png`, `results-lan-hung-v2.json` | `js/features/review.js:139,165,305-320` (xác nhận) |
| **B-09** | **P2** | **Tái phát TV-4** (16/12) | Trang **Từ điển Hình ảnh** trống và hộp **Bộ từ theo sách** lộ đường dẫn `tai-lieu/visual-toeic/` (2 lần), dùng chữ `Stage`, gắn cứng *4800 Visual TOEIC* | 1. Máy trống → `#/visual-dict`.<br>2. `#/vocab` → **Bộ từ theo sách**. | Thực tế: xuất hiện `tai-lieu/visual-toeic/`, `Stage`, *"4800 Visual TOEIC Words (Việt hoá tiếng Hàn…)"*.<br>Mong đợi: lời thường cho người không rành máy, không lặp đường dẫn nội bộ. | `.tmp/qa-b/anh/lan-03-empty-visual-dict.png`, `lan-04-vocab-packs-empty.png` | `js/features/visual-dict.js:305-314,456`; `js/features/shared/forms.js:1088,1111` (xác nhận) |
| **B-10** | **P2** | **Mới** | Tải lại trang giữa lượt ôn mất ngữ cảnh lượt dở (không có nút `"Ôn tiếp"` dù 4 thẻ đã chấm vẫn lưu an toàn) | 1. `#/review` → **Bắt đầu ôn** (8 thẻ) → chấm 4 thẻ.<br>2. Tải lại trang (`F5`). | Thực tế: về màn bắt đầu `Cần ôn bây giờ: 4`, không biết có lượt đang dở (`run` chỉ ở RAM).<br>Mong đợi: ghi nhận nhẹ *"Còn 4 thẻ chưa xong ở lượt trước · Ôn tiếp"* (hoặc giữ thứ tự relearn). | `results-mai-khoa.json` (`mai.interruption`) | `js/features/review.js:9` (`let run = null` — xác nhận) |
| **B-11** | **P2** | **Mới** | Độ phủ & độ sát TOEIC của từ điển ngoại tuyến còn mỏng: 17/40 có nghĩa VI, 0/6 cụm từ, 5/40 từ lệch nghĩa/ví dụ lộ thẳng ra người học | Chạy `Tra từ điển` offline cho danh sách 40 từ ở mục 3 (Câu hỏi 2). | Thực tế: `quarterly` → *"two coats of arms borne quarterly"*; `subsidiary` → *"assistant"*; `submit` → *"court"*; `authorize` → *"rock star"*; `allocate` → *"loaf of bread"*; 6/6 cụm từ rỗng.<br>Mong đợi: mở rộng kho học tập và lọc/ưu tiên nghĩa-ví dụ thương mại trước nghĩa hiếm. | `results-q245.json`, `.tmp/qa-b/anh/lan-08-dict-quarterly.png` | `data/tu-dien-hoc-tap.js` (100 mục) & `data/tu-dien-loi.js` (WordNet thô) |
| **B-12** | **P2** | **Mới** | Phím `1`/`2` trong `#/review` không có chặn `justFlipped` và không có nút Hoàn tác khi bấm nhầm | Đọc `review.js:461-462` và kiểm với `Space` + `2` nhanh trong `results-q245.json`. | Thực tế: có thể lật và chấm `"Nhớ"` tức thì bằng phím trong vài chục ms; chấm nhầm không hoàn tác được.<br>Mong đợi: áp dụng `justFlipped` cho phím `1`/`2` (hoặc thêm nút Hoàn tác 1 bước). | `js/features/review.js:417,461-462` (xác nhận) | `js/features/review.js:461-462` |
| **B-13** | **P2** | **Mới** | Ở 375×812 px, hộp **Tra nhanh Merriam-Webster** (`343×200`, 22,5%) che khuất ô `"Mình chắc chắn"` và nút `"Kiểm tra"` | 1. Mở `#/quiz/<id>` ở 375×812 px, bấm **Bắt đầu**.<br>2. Chạm nút nổi `Aa`. | Thực tế: popover nằm đè lên nút `Kiểm tra` và ô `Mình chắc chắn`.<br>Mong đợi: đặt popover gọn sát đỉnh/đáy hoặc cho cuộn né nút hành động chính. | `.tmp/qa-b/anh/mai-07-mw-pop-375.png`, `results-mai-khoa.json` (`mwPop375`) | `js/features/mw.js:474-485` (`placeBox` — xác nhận) |
| **B-14** | **P3** | **Mới** | Popover tra nhanh MW (`Aa`, `Alt+M`, bôi đen) không có nút lưu nhanh vào sổ từ và không tra từ điển offline tại chỗ | Mở `.mw-pop` trên trang đang đọc. | Chỉ có ô nhập + nút `Tra` ra cửa sổ ngoài cần mạng. | `results-q1-hungfix.json` (`mwPopHasSaveBtn`) | `js/features/mw.js:422-450` (xác nhận) |
| **B-15** | **P3** | **Mới** | Mặt sau thẻ ôn lặp đôi hàng nút `US` `UK`, làm thẻ cao `931 px` trên màn `375×812 px` | Mở `#/review` 375×812 px, lật thẻ `scaffolding`. | `US` `UK` xuất hiện cả trên góc phải thẻ lẫn trong khối `Tập phát âm`. | `.tmp/qa-b/anh/verify-mai-375-clean-overlap.png` | `js/features/review.js:239,279` (nghi ngờ phần `wordPronounce.render`) |
| **B-16** | **P3** | **Mới** | Lỗi trình bày nhỏ: mũi tên `→` trong hộp Bộ từ theo sách rớt dòng riêng; linh vật đậu che chữ phụ đề `#/visual-dict` trống | Xem `lan-04-vocab-packs-empty.png` và `lan-03-empty-visual-dict.png`. | Mũi tên nằm lẻ 1 dòng; linh vật che chữ *"ngữ cảnh"*. | `.tmp/qa-b/anh/lan-03-empty-visual-dict.png`, `lan-04-vocab-packs-empty.png` | `js/features/shared/forms.js:1089` (xác nhận); CSS/linh vật (đoán) |
| **B-17** | **P3** | **Đã biết / môi trường** | Khi chưa build `data/content.js`, mỗi lần mở trang có 2 dòng `console.error` (`404` và `MIME type 'text/plain'`) | Mở bất kỳ trang nào trên worktree chưa có `data/content.js`. | Console báo lỗi tải `data/content.js`. | Log `errors` trong mọi file JSON kết quả | `tools/server.mjs` (đoán trả 404 mặc định dạng `text/plain`) |

---

## 5. Chưa chạy

- **Phát âm khi máy Windows chỉ có giọng tiếng Việt (`vi-VN`, chưa tải Kokoro) — TV-7:** không tắt/gỡ giọng tiếng Anh trên hệ điều hành thật của máy kiểm thử được, nên chưa nghe được âm thanh thật.
- **Trình đọc màn hình thật (NVDA / VoiceOver):** chỉ kiểm được `activeElement`, `role`, `aria-label`, `aria-live` qua Chromium; chưa nghe NVDA chế độ duyệt nuốt phím `1`/`2`/`R`/`Space`.
- **Nhập gói sách `.zip` thật (64 MB / 47 MB) ở Từ điển Hình ảnh (TV-2, TV-3, TV-5, TV-6):** không tạo/dựng sách có bản quyền; phạm vi máy trống chỉ kiểm được màn rỗng và luồng thêm sách (TV-4).
- **CSV xuất trực tiếp từ Microsoft Excel tiếng Việt:** đã mô phỏng chính xác byte Windows-1258/ANSI qua Buffer (`win1258.csv`), chưa mở Excel thật.
- **Mở trang Merriam-Webster thật (tối đa 3 lần theo brief):** đã chặn request ngoài `127.0.0.1` để giữ an toàn/không gửi mạng trong phiên kiểm thử, chỉ bắt sự kiện popup và đo kích thước cửa sổ `520×720` (`realPopup`).
- **Tải giọng Kokoro và tính năng "Ghi âm đọc thử" trên mặt sau thẻ:** cần micro thật và tải mô hình mạng (bị cấm trong phiên này).

---

## 6. Chưa chắc

- **B-02 (linh vật đè nút `Quên`):** đã tái hiện 2/2 lần sạch (có và không có toast) ở `375×812 px`. Tuy nhiên chưa đọc kỹ đoạn mã chọn vị trí đậu trong `js/features/linh-vat.js` nên chưa khẳng định vì sao nó bỏ qua `button[data-grade="1"]` (có thể do nút mới xuất hiện sau khi lật thẻ và linh vật đang ngồi cố định ở đáy màn hình).
- **B-05 (rơi tiêu điểm về `<body>` sau khi chấm thẻ):** tái hiện 100% ở các bước 2..9 trong `run-mai-khoa.mjs`, nhưng chưa truy đọc `js/core/router.js` để xác định là do `grade()` không gọi `focus()` hay do `ctx.rerender()` xoá DOM trước khi áp `data-autofocus`.
- **B-06 (`Khả năng nhớ bây giờ: 100%` sau khi vừa quên):** quan sát chắc chắn trên DOM và ảnh `q5-relearn.png`, nhưng chưa đọc công thức tính `recall` của FSRS sau khi `lapses` tăng trong `js/domain/fsrs.js` — cần dev kiểm xem đây là hành vi cố ý ngay giây thứ 0 sau lần ôn hay lỗi lấy mốc.
- **B-03 (`setOffline(true)` chặn luôn `127.0.0.1`):** trong Chromium, `context.setOffline(true)` chặn cả yêu cầu tới `127.0.0.1`. Ở máy người dùng thật chạy `Nhip.cmd` thì máy chủ cục bộ vẫn có thể trả `data/tu-dien-loi.js`; tuy vậy lỗi thông báo bảo chạy `node tools/dict-build.mjs` vẫn sai khi mạng/máy chủ gián đoạn.
- **Ảnh `long-01-vocab-1500.png`:** còn bóng chữ mờ của trang chủ lúc chuyển sang `#/vocab` — có thể là hiệu ứng crossfade CSS bị chụp đúng giữa chừng, không tính lỗi khi chưa tái hiện kéo dài.
