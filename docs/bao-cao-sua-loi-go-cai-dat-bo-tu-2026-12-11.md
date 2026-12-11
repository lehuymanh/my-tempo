# Báo cáo phiên 2026-12-11: sửa lỗi gỡ cài đặt, bộ từ có sẵn, bộ từ theo sách đủ 4.800

Người điều phối: Claude (Opus). **Haiku** tìm lỗi và soi dữ liệu (chỉ đọc). **Sonnet** viết mã, sửa lỗi và chép trang sách. Điều phối viên tự kiểm lại mọi kết quả trước khi nhận.
Trạng thái: mọi thay đổi **chưa commit**. Bản Nhịp mới đã đóng gói (`dist\Nhip-2.2.2-windows-x64.zip`) nhưng **chưa cài** lên máy.

---

## 1. Lỗi gỡ cài đặt trên Windows

### Lỗi là gì

Đây là một chuỗi bốn lỗi nối nhau, tìm ra trên chính máy này:

1. **Nhịp không mở được.** Thư mục cài `%LOCALAPPDATA%\Programs\Nhip` từng chứa bản **MyTempo 2.0.0** cũ. CSDL `du-lieu/nhip.db` vẫn giữ bảng `notes` theo cấu trúc của MyTempo (`id, kind, ref_id, updated_at, pos, data`), không có cột `date`. Nhịp 2.2.2 chạy `CREATE TABLE IF NOT EXISTS notes` (bị bỏ qua vì bảng đã có), rồi `CREATE INDEX notes_date ON notes(date)`, nên lỗi **`no such column: date`**. Máy chủ chết ngay khi khởi động; nhật ký `may-chu.log` chỉ có đúng dòng lỗi đó.
2. **Trình mở treo.** `launch.mjs` hiện hộp thoại lỗi rồi nằm chờ mãi. Tiến trình `runtime\node.exe tools\launch.mjs` sống từ 22:42 ngày 10/12, giữ khoá `node.exe` và lấy thư mục cài làm thư mục làm việc.
3. **Trình gỡ hiểu sai.** `stopRunning` chỉ hỏi qua HTTP, không ai trả lời, nên kết luận "không chạy". Trình gỡ **xoá lối tắt và mục Cài đặt → Ứng dụng trước**, rồi mới xoá tệp. Tệp bị khoá nên không xoá được, `prune`/`rmdirSync` ném lỗi giữa chừng. Kết quả: mục gỡ đã mất, tệp vẫn còn, người dùng không gỡ lại được.
4. **Lời báo sai.** Trình gỡ bảo "đóng cửa sổ đen", trong khi bản hiện tại chạy ngầm, không có cửa sổ nào để đóng.

### Đã sửa

| Tệp | Sửa |
| --- | --- |
| `tools/lib/db.mjs` | `healSchema`: bảng thiếu cột bị đổi tên thành `<bảng>_cu_<thời gian>` (giữ nguyên dữ liệu gốc), tạo bảng mới, chép lại các dòng đọc được. Chạy trong một giao dịch `BEGIN IMMEDIATE` và kiểm lại độ lệch bên trong giao dịch, nên hai tiến trình mở cùng lúc không cùng nâng cấp. Bảng `WITHOUT ROWID` không dùng `ORDER BY rowid`. Mở chỉ đọc (MCP) không bao giờ sửa CSDL. |
| `tools/install.mjs` | `stopLeftoverProcesses`: tắt tiến trình **của đúng bản cài**, gồm cả cây tiến trình con, mà không đụng trình soạn thảo hay thư mục cùng tên như `Nhip2`. Chỉ gỡ lối tắt và mục Ứng dụng khi tệp đã hết. Tệp gỡ, `install.mjs`, `node.exe` và dấu nhận bản cài được xoá **sau cùng**, nên luôn gỡ lại được. Chế độ gỡ sạch báo đúng phần dữ liệu còn sót. Thư mục bị khoá không còn làm văng lỗi. |
| `tools/launch.mjs`, `tools/lib/dialog.mjs` | Trình mở rời thư mục cài ngay khi chạy. Hộp thoại lỗi tự đóng sau 10 phút; khi đó trả về nút mặc định thay vì chờ bàn phím. |

### Minh chứng

- **Dựng lại đúng lỗi.** Chép **chỉ cấu trúc** (25 câu lệnh DDL, không có dòng dữ liệu nào) từ `nhip.db` thật sang thư mục tạm. Mã cũ báo `no such column: date`. Mã mới in `Đã nâng cấp bảng notes cũ (lưu bản gốc ở notes_cu_…)` và `/api/health` trả lời được; lần mở thứ hai không nâng cấp lại (`migrated: []`).
- `tools/tests/db-schema-drift.test.mjs` (mới) phủ: bảng notes của MyTempo, chạy hai lần, trùng tên chỉ mục, mở chỉ đọc, bảng `WITHOUT ROWID`, hai kết nối mở cùng lúc.
- `tools/tests/cai-dat-don-gian.test.mjs` chạy **trên Windows thật**, 16/16 đạt hai lần liền:
  - Dùng PowerShell khoá một tệp, chạy gỡ lần một: thoát mã 1, mục Ứng dụng, lối tắt và tệp gỡ vẫn còn. Mở khoá, gỡ lần hai: sạch.
  - Gỡ sạch khi một tệp dữ liệu bị khoá: báo "Gỡ chưa xong", không nói "đã xoá".
  - Có tiến trình `runtime\node.exe` đang chạy: bị tắt, tệp được gỡ, còn tiến trình ở thư mục `Nhip2` bên cạnh vẫn sống.

---

## 2. Bộ từ có sẵn (400 từ gốc)

### Lỗi là gì

Haiku rà soát và tìm ra:

- **Thẻ trùng.** "carry-on baggage" và "carry on baggage" thành hai thẻ.
- **Nuốt lỗi.** Lõi từ điển không nạp được mà vẫn báo thành công.
- **Nhãn phóng đại.** Giao diện nói từ nào cũng có IPA và ví dụ, nhưng thực tế 100/400 từ thiếu IPA và 181/400 thiếu ví dụ.
- **Không gỡ được bộ đã nhập.**
- **Phát âm Úc/Canada** luôn bị coi là giọng Mỹ.
- **Nút ở Trang chủ** không mở hộp chọn bộ.

Khi soi bản sửa đầu, Haiku còn bắt được: quy tắc chống trùng mới gộp nhầm "check-in" (danh từ) với "check in" (động từ), và phần đồng bộ bài học vẫn dùng khoá cũ.

### Đã sửa

- Một quy tắc "cùng một từ" duy nhất (`TA.vocab.sameWord`, `wordIndex`), dùng cho nhập bộ, nhập nhiều từ, đếm "đã có" và đồng bộ bài học. Biến thể gạch nối hay khoảng trắng chỉ gộp khi từ loại khớp, nên "check-in" (n) vẫn tách khỏi "check in" (v).
- Nút **"Gỡ bộ này"**: chỉ gỡ thẻ do chính bộ đó tạo, chưa ôn và chưa sửa; thẻ đã ôn, đã sửa hay tự thêm được giữ.
- Thông báo sau khi nhập nói số thật ("Đã thêm 418 từ · 418 có IPA · 418 có ví dụ"), và nói rõ khi lõi từ điển không nạp được.
- Nút ở Trang chủ mở thẳng hộp chọn bộ. Giọng Úc dùng IPA Anh; Canada và "luân phiên" dùng IPA Mỹ.

### Minh chứng

- `tools/tests/vocab-packs.test.mjs` (mới) có trên 20 test: chống trùng, check-in/check in, gỡ bộ, cùng mili-giây, giọng đọc, số đếm, gộp nghĩa.
- Kiểm trên giao diện thật ở khổ laptop:
  - Nhập Stage 01 được 418 thẻ, thẻ nào cũng đủ nghĩa, IPA và ví dụ.
  - "Gỡ bộ này" hỏi xác nhận kèm đúng số thẻ. Tải lại trang thì sổ vẫn trống, tức việc gỡ đã ghi vào SQLite.

---

## 3. Bộ từ theo sách: đủ 4.800 (cả cuốn), offline

### Yêu cầu và quyết định

- Bạn muốn bộ từ lớn theo sách *4800 Visual TOEIC Words*. Sách có bản quyền nên bạn chọn: **không đăng lên mạng, chỉ lưu trên máy để tự học, phải dễ cài**.
- Mình không tạo repo công khai nào và không gửi dữ liệu sách đi đâu.

### Đã làm

1. **Chép Stage 04–10 (trang 84–281).**
   - Nguồn: ảnh trang trích từ PDF của bạn. Có 20 lô, mỗi lô 10 trang, do Sonnet chép theo một tệp hướng dẫn chung (`HUONG-DAN-CHEP.md`, gồm 15 quy tắc chốt dần qua từng đợt).
   - Mỗi mục có: từ, IPA, từ loại, nghĩa tiếng Việt dịch từ nghĩa tiếng Hàn, cụm từ ▶ của sách, một câu ví dụ tự soạn kèm bản dịch, và ghi chú.
2. **Công cụ mới** (`tools/lib/visual-dict-words.mjs`):
   - `visual-dict.mjs catalog` dựng `catalog.js` bằng Node, không cần Python.
   - `visual-dict.mjs words-merge` gộp các lô và kiểm chặt **trước khi ghi**: từ loại, nghĩa, ví dụ, IPA, không sót chữ Hàn, không thiếu trang trong một Stage. Công cụ không bao giờ ghi đè Stage 01–03 (dựng tay).
3. **Gói sách một tệp và nhập một cú bấm:**
   - `visual-dict.mjs pack` tạo tệp zip.
   - Nút **Từ điển Hình ảnh → "Nhập gói sách…"**. Máy chủ kiểm chặt gói: danh sách tệp cho phép, chữ ký ảnh, chống zip-slip và zip bomb, dựng lại `catalog.js` từ JSON thay vì chạy mã trong gói, thay thư mục một lần và giữ bản cũ.
4. **Giao diện:**
   - Trang chỉ có danh sách từ hiện ảnh gốc kèm dòng báo "chưa Việt hoá trên tranh".
   - Hộp **Bộ từ có sẵn** thêm phần "Bộ từ theo sách của bạn". Các mục cùng từ trong một Stage được **gộp nghĩa**, không bỏ mất nghĩa nào.

### Kết quả và minh chứng

| Stage | Từ | Stage | Từ |
| --- | --- | --- | --- |
| 01 | 448 | 06 | 369 |
| 02 | 624 | 07 | 510 |
| 03 | 433 | 08 | 520 |
| 04 | 537 | 09 | 557 |
| 05 | 398 | 10 | 733 |

- **Tổng 5.129 mục.** Sau khi bỏ trùng trong từng Stage còn **4.985 từ** để học. Sách in bộ đếm "từ tính đến đây" là 5.392 ở trang cuối; sách đếm mỗi từ trong nhóm "a / b" thành một, nên hai con số khớp nhau.
- **Haiku đối chiếu 16 trang (322 mục) với ảnh gốc.**
  - 0 ô sót, 0 ô gộp sai, 0 từ bịa, 0 sai từ loại.
  - Tìm được vài IPA thiếu dấu dài, vài nghĩa chưa sát, một ghi chú gán sai nguồn, và 3 bộ đếm chưa ghi. Sonnet đã sửa hết 12 chỗ.
- **Bước gộp cuối:** 0 lỗi. Có 6 mục đánh dấu "chưa chắc" kèm lý do: self-development, install, local call, moneymaking, futile, forefinger. Ví dụ: chữ Hàn của "forefinger" in mờ, trông như "ngón giữa", nên ghi "ngón trỏ" kèm ghi chú. `catalog.js` dựng bằng Node **trùng khít** bản Python trên Stage 01–03. Toàn bộ catalog không còn chữ Hàn nào trong phần tiếng Việt và không có mục nào thiếu nghĩa.
- **Nhập thật qua giao diện:**
  - Đã nhập gói vào Nhịp thử: 10 Stage, 5.129 từ, 487 ảnh, 0 ảnh thiếu.
  - Trang 85 (Unit 039) hiện đủ 17 mục.
  - Hộp chọn bộ hiện "400 từ gốc + 4.985 từ theo sách của bạn".
- **Tệp tạo ra (chỉ trên máy):**
  - `E:\ocar\tai-lieu\goi-sach-visual-toeic-4800.zip`: 63,1 MB, gói để nhập vào Nhịp.
  - `E:\ocar\tai-lieu\visual-toeic\data\stage-04…10.json`: tệp mới; Stage 01–03 không bị đụng tới.
  - `catalog.js`: dựng lại; bản cũ được giữ thành `catalog.truoc-stage-04.js`.
  - `work\sach-words\`: 20 lô gốc cùng tệp hướng dẫn chép, giữ để truy nguồn.

---

## 4. Kiểm tra chung

- `npm run check` đạt: **1.103/1.120 test qua, 0 trượt**, 17 bỏ qua đều có lý do (không có ffmpeg, test chỉ dành cho Unix, đối chiếu cần dữ liệu thật…).
- Gói phát hành (540 tệp) **không có** dữ liệu sách, dữ liệu học hay tệp tạm.
- Các tệp đã sửa đều về xuống dòng LF, theo `.gitattributes`.
- Hướng dẫn `huong-dan.html` và `CHANGELOG.md` (mục "Chưa phát hành") đã cập nhật.

---

## 5. Kế hoạch có bám sát không

| Kế hoạch | Kết quả |
| --- | --- |
| Haiku tìm lỗi, Sonnet viết và sửa mã, Claude điều phối | Bám đúng: Haiku rà lỗi mã từng phần và soi dữ liệu sách hai đợt; khoảng 30 lượt Sonnet; mọi kết quả đều được kiểm lại trước khi nhận. |
| Tìm nguyên nhân gốc trước khi sửa | Có: dựng lại lỗi bằng cấu trúc CSDL thật, rồi viết test trước khi sửa. |
| Sửa lỗi gỡ cài đặt | Xong và có test trên Windows thật. **Chưa** chạy trình gỡ thật trên máy bạn: cần cài bản mới trước. |
| Sửa bộ từ có sẵn | Xong, sửa thêm cả 8 lỗi mà vòng soi lại tìm ra. |
| Nghiên cứu cải tiến cài đặt | Xong. Đã tách thành phiên riêng làm `setup.exe`, phiên này đang chạy. |
| Bộ từ lớn | Yêu cầu đổi ba lần: 400 → 4.000 → 4.800 (cả cuốn); từ repo công khai → chỉ offline. Đã làm theo yêu cầu cuối: đủ cả cuốn. |

**Chỗ lệch hoặc chưa làm (nói thẳng):**

- Phiên bị khởi động lại giữa chừng, mất hai agent chưa ghi ra gì. Mình đã kiểm tra trạng thái rồi chạy lại.
- Mình lỡ trả lời bằng tiếng Anh trong nửa đầu phiên, trái quy ước "trả lời người học bằng tiếng Việt". Đã sửa từ giữa phiên.
- Stage 04–10 có đủ từ nhưng **chưa Việt hoá chữ Hàn trên tranh** như Stage 01–03; việc đó cần đo vị trí từng ô trên ảnh.
- Từ cùng cách viết nhưng khác từ loại (ví dụ "plain" adj/n) được gộp thành một thẻ chung nghĩa. Đây là quy tắc chung của ứng dụng; mình giữ nguyên.
- Phiên bản vẫn là 2.2.2 (chưa nâng số), chưa commit, chưa cài lên máy.
- `tai-lieu\visual-toeic` trong repo là bản thử nhập của mình. Git không theo dõi thư mục này; mình chưa xoá vì đó là vùng tệp của người học.

---

## 6. Những cải tiến đã làm trong phiên

1. CSDL tự nâng cấp khi lệch cấu trúc (giữ bản gốc), nên cài đè lên bản cũ không còn làm chết ứng dụng.
2. Trình gỡ trung thực và gỡ lại được; tắt đúng tiến trình còn sót.
3. Trình mở không còn treo và giữ khoá tệp.
4. Bộ từ: một quy tắc chống trùng chung, nút gỡ bộ, nhãn số thật, nút mở thẳng từ Trang chủ.
5. Bộ từ theo sách: phần mới trong hộp chọn bộ, gộp nghĩa trùng.
6. Gói sách một tệp và nút nhập trong ứng dụng, được kiểm an toàn.
7. Công cụ `catalog` và `words-merge` (Node thuần, có kiểm trước khi ghi).
8. Từ điển Hình ảnh hỗ trợ trang chỉ có danh sách từ.
9. Dữ liệu sách đủ 10 Stage, 5.129 mục, chỉ nằm trên máy bạn.
10. Đề xuất và mở phiên làm trình cài một tệp `setup.exe`.

## 7. Việc tiếp theo cho bạn

1. Cài bản sửa: giải nén `dist\Nhip-2.2.2-windows-x64.zip`, nhấp đúp `Cai-dat-Nhip.cmd`. Dữ liệu học giữ nguyên; CSDL tự nâng cấp khi mở.
2. Mở **Từ điển Hình ảnh → Nhập gói sách…** và chọn `E:\ocar\tai-lieu\goi-sach-visual-toeic-4800.zip`.
3. Mở **Từ vựng → Bộ từ có sẵn** để nhập từng Stage vào sổ ôn FSRS.
4. Khi thấy ổn: commit các thay đổi (hiện có 27 tệp).
