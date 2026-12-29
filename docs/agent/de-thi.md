# Dựng đề thi thử (phòng thi `#/exam`)

Dùng khi người học đưa **cả một đề TOEIC** (200 câu, riêng phần nghe, phần đọc, hoặc **mini test** của trung tâm, mỗi nơi một kiểu) để làm trong phòng thi của ứng dụng: tệp nghe (MP3), đề in (PDF), khoá đáp án, hoặc bảng tính tự soạn. Bài học, bài tập lẻ và đáp án của bài đã có: theo `docs/agent/them-bai-hoc.md` (quy trình chuẩn; mọi luật "không bịa đáp án", "hỏi trước", báo cáo ở đó vẫn áp dụng ở đây).

Tóm tắt: `status` → chọn ngày → `mock new` (hoặc `mock import`) → [tệp nghe đến sau: `mock audio`; băng ETS không có bảng thời gian: `mock cues`] → [đề hoặc bản lời thoại là PDF/DOCX có chữ: `read` → `mock fill`] → `answers` khi có khoá → `verify` → `npm run build` → `clean` → báo cáo.

Người học tự làm được không cần agent: trang **Tạo đề thi thử** (`#/mock/new`, mở bằng Nhip.cmd; nút ở trang Bài tập, Ctrl K; có lựa chọn Mini test, ô dải câu và số phút phần Reading, và **nhận bảng đề** CSV, XLSX, Aiken, GIFT như `mock import`: mục 5). Công cụ MCP `nhip_create_mock` bọc đúng lệnh `mock new` (cùng `parts` kể cả `mini`, `cau`, `docPhut`), và `mock import` khi có `table` (bảng trong hộp thư hoặc `tai-lieu/`; không kèm `parts`, `cau`, `images`); `nhip_fill_mock` bọc `mock fill` (chữ của đề hoặc của bản lời thoại qua `text` hoặc `file` trong hộp thư; `overwrite` chỉ khi người học yêu cầu).

## 1. Chọn đường

| Người học đưa | Làm |
| --- | --- |
| MP3 nghe, PDF đề, tệp khoá | `mock new` (mục 3) |
| **Mini test** của trung tâm (100 câu, khoảng 60 phút, hoặc cấu trúc khác) | `mock new --parts mini`, hoặc `--cau <dải số câu của đề gốc>` kèm `--doc-phut` (mục 3, "Mini test"); đề đánh số lại từ 1: hỏi người học số của đề gốc, hoặc `mock import` có cột `part` |
| Bảng tính (`.xlsx`, `.csv`) theo mẫu cột, hoặc Aiken, GIFT | `mock import` (mục 5); người học tự làm được: thả bảng ở bước 2 của trang Tạo đề thi thử |
| Đề là PDF/DOCX có chữ và muốn có chữ đề trong ứng dụng | `mock new` dựng khung, `read`, `mock fill` (mục 4) |
| Bản lời thoại (audio script) của đề, muốn xem lời thoại sau khi làm | `read` bản lời thoại, `mock fill` lần nữa với tệp đó (mục 4: lời thoại Part 3–4) |
| Tệp nghe đến sau khi đề đã dựng | `mock audio` (mục 3) |
| Băng ETS không có bảng thời gian, muốn phòng thi tự chuyển câu theo băng | `mock cues` (mục 3) |
| Đề là PDF scan hoặc ảnh | `mock new --pdf` hoặc `--image` làm đề in; chữ đề chỉ điền khi chép tay nguyên văn (mục 4, `render`) |

Đề **không cần** chữ trong ứng dụng: phòng thi có chế độ phiếu trả lời (đề in hiện bên trái, người học tô đáp án ở lưới bên phải), và đề không có tệp đề in nào (người học cầm sách) vẫn hợp lệ khi mọi câu đều trống. Không cố gõ lại 200 câu nếu người học không cần.

## 2. Quy ước tên tệp

Tên được xếp bằng một bộ quy tắc duy nhất (`TA.exam.arrangeAudio`, `arrangeImages` trong `js/domain/exam.js`; trang `#/mock/new` và `mock new` dùng chung). Không phân biệt hoa thường, dấu, `_`, khoảng trắng. **Tên lạ, trộn kiểu, trùng: dừng, không tạo gì, liệt kê tên và các mẫu. Không đoán tệp nào là Part nào: hỏi người học** (hoặc nhờ họ gửi lại tệp đặt tên theo mẫu).

| Tệp nghe | Thành |
| --- | --- |
| Một tệp duy nhất (tên tuỳ ý) | cả phần nghe: `exam.listening.audio` |
| `part1.mp3`, `Part_2`, `p3`, `LC-Part-4`, `Test1_Part3` | băng theo Part: `exam.listening.tapes` (mỗi Part 1–4 tối đa một tệp, phát nối tiếp, có thể bỏ Part) |
| `q7`, `07`, `7`, `p2-07`, `part1-05`, `cau-12` (câu 1–100) | tệp của một câu: `questions[].audio` |
| `p3-32-34`, `32-34`, `71-73` (Part 3–4) | tệp của cả đoạn hội thoại, bài nói: đoạn mới `p3-32-34` dùng chung cho các câu 32–34 |
| `directions1`, `directions-1`, `huong-dan-part-2` | băng hướng dẫn: đoạn `directions-N`, phát trước câu đầu của Part N |

Số trần chỉ nhận khi cả tên là số (`07.mp3`); `track-02.mp3`, `bai nghe so 2.mp3` không nhận (số thứ tự của đĩa chưa chắc là số câu). Không trộn băng theo Part với tệp theo câu. Part ghi rõ mà trái số câu (`part1-12`: câu 12 thuộc Part 2) cũng không nhận.

Ảnh (`--image`): `1.jpg`, `q3.png`, `part1-05.png` là ảnh của một câu (1–200); `p3-32-34.png` là ảnh của một đoạn (Part 3, 4, 6, 7); **một** ảnh không có số, khi chưa có PDF, là ảnh trang đề in (`exam.paper`). Nhiều ảnh không số, hoặc ảnh không số khi đã có PDF: dừng.

Hộp thư `content/_inbox/` thêm `-2` vào tên khi trùng (`part1-2.mp3` bị đọc là "câu 2 của Part 1"). Tệp trong hộp thư mà tên bị đổi như vậy: đưa lại tên gốc bằng cách chép sang `.tmp/` rồi đổi tên, hoặc hỏi người học; trang `#/mock/new` đã gửi tên gốc kèm đường dẫn.

## 3. `mock new`

```bash
node tools/content.mjs mock new --date 2026-10-12 --title "ETS 2024 Test 1" \
  --audio content/_inbox/2026-10-12/part1.mp3 content/_inbox/2026-10-12/part2.mp3 content/_inbox/2026-10-12/part3.mp3 content/_inbox/2026-10-12/part4.mp3 \
  --pdf content/_inbox/2026-10-12/de-thi.pdf --key content/_inbox/2026-10-12/khoa.txt
```

- Buổi mới `<ngày>-de-thi-<slug>`; **ngày đó đã có buổi thì từ chối** (mã 1, in các buổi đó): thêm đề vào buổi đã có bằng `--session <id>` (tạo thêm một bài `kind: mock` trong buổi đó, không đụng phần còn lại). Ngày lấy theo mục 3 của `them-bai-hoc.md`; không suy ra được thì hỏi.
- 200 câu khung: `id` `q<số câu>`, `part` theo số câu (TA.toeic.partOfNo), `choices` 4 (Part 2: 3). `--parts L` chỉ câu 1–100, `--parts R` chỉ câu 101–200 (không nhận `--audio`), `--parts mini` và `--cau`: mini test, đề ít câu (bên dưới).
- Tệp chép vào `tai-lieu/<id>/` như `attach` (tên ASCII, tệp giống hệt không chép lại, tên trùng thêm `-2`): PDF và ảnh vào `resources`; tệp nghe và tệp khoá thì không (lộ đáp án, và nghe đã có trong phòng thi).
- `--key <tệp.txt>` hoặc `--key -` (stdin): chữ khoá, dạng `answers` nhận (`101 A`, `1B 2C`, `101-105: ABCDA`). Chỉ nhận **tệp chữ**; khoá nằm trong DOCX/PDF thì `read` trước rồi đưa các dòng khoá qua stdin. Câu có trong khoá: `answer` + `"answerSource": "tai-lieu"`; không có: `answer: null`. Không tự điền, không đoán. Khoá đánh số 1–100 cho đề chỉ phần đọc được ánh xạ theo thứ tự, có cảnh báo để đối chiếu; chữ cái vượt số lựa chọn (đáp án D ở Part 2) thì lỗi và không tạo gì.
- `--dry-run`: chỉ in sẽ làm gì (không ghi, không chép tệp); `--json`: một dòng JSON thay bản in.
- Lệnh in cây câu hỏi theo Part (số câu, đáp án đã có), tệp đã chép, chỗ thiếu đáp án và các lưu ý. Mỗi ▲: xử lý hoặc nêu trong báo cáo.
- Lỗi ở giữa chừng: hoàn tác (tệp mới chép, thư mục buổi vừa tạo); không để lại nửa chừng.
- Chưa có tệp nghe: đề vẫn tạo được (người học nghe băng riêng và bấm Next). Thêm tệp nghe sau bằng `mock audio` (bên dưới; mẫu khối nghe `content/examples/2026-10-12-vi-du-de-thi-thu/`), rồi `npm run validate`. Thêm khối nghe cho đề đã tạo không phải là đổi đề bài; sửa câu hỏi đã có thì vẫn phải hỏi trước.

**Băng theo Part** (`exam.listening.tapes`): mỗi mục `{ "part": "1"…"4", "audio": "tai-lieu/<id>/part1.mp3", "cues": [{ "no": 1, "start": 25 }, …] }`. `audio` hoặc `tapes`, không cả hai; mỗi Part tối đa một băng; `cues` (tuỳ chọn) tăng dần theo `start` (giây), `no` thuộc Part của băng. Có `cues` ở mọi băng thì phòng thi tự chuyển câu theo băng; thiếu thì người học bấm Next. `cues` chỉ ghi khi có căn cứ: mốc người học hoặc tài liệu đưa (cột `start` của `mock import`, bảng thời gian), hoặc `mock cues` (khoảng lặng của băng, ghi `cuesSource: "silence"`); không bao giờ đoán bừa.

### Mini test và đề có cấu trúc riêng: `--parts mini`, `--cau`, `--doc-phut`

Mỗi trung tâm làm mini test một kiểu (số câu, số Part, thời gian khác nhau), nên đề không nhất thiết đủ 200 câu. Số câu **giữ như đề gốc 200 câu** (không đánh số lại): Part suy từ số câu (câu 1–6 Part 1, 7–31 Part 2, 32–70 Part 3, 71–100 Part 4, 101–130 Part 5, 131–146 Part 6, 147–200 Part 7), nên màn thi, điểm theo Part, sổ lỗi sai và quy ước tên tệp (`q7.mp3`, `p3-32-34.mp3`) dùng nguyên số câu đó.

- `--parts mini` là **mẫu mặc định**: 100 câu, Nghe 50 (Part 1 câu 1–4, Part 2 câu 7–19, Part 3 câu 32–49, Part 4 câu 71–85), Đọc 50 (Part 5 câu 101–115, Part 6 câu 131–138, Part 7 câu 147–173), phần Đọc 35 phút (cả đề khoảng 60 phút); bài có `scope` `mix`. Tương đương `--cau 1-4,7-19,32-49,71-85,101-115,131-138,147-173 --doc-phut 35`; đổi được bằng `--cau` (thay dải câu của mẫu) và `--doc-phut` (thay số phút của mẫu). Mẫu nằm ở `TA.exam.MINI`.
- `--cau <dải>` dựng đúng những câu đó: `1-4,7-19,101-115` (ngăn bằng dấu phẩy; câu trùng, ngoài 1–200, dải ngược: lỗi, không tạo gì). Không dùng cùng `--parts L|R|full` (chọn một); `--parts mini --cau …` thì `--cau` thay dải của mẫu.
- `--doc-phut <phút>` (1–180) là thời gian phần Đọc, ghi vào `exam.timing.reading`. Không có thì: 35 với `--parts mini`; đề dưới 100 câu đọc theo tỉ lệ (75 phút cho 100 câu, làm tròn lên); đủ 100 câu đọc 75 phút. Đề không có câu đọc: lỗi. `mock import` nhận `--doc-phut`, không nhận `--cau`, `--parts mini` (số câu theo cột `no`).
- Điểm ước tính của đề dưới 100 câu mỗi phần quy theo tỉ lệ ra thang 100 câu rồi tra bảng (kém chính xác hơn; màn kết quả ghi rõ); đề chỉ một phần thì không có điểm quy đổi.
- **Đề đánh số lại 1–100 (không giữ số của đề gốc)**: công cụ **không đoán Part** từ số câu. Hỏi người học mỗi câu ứng với số nào của đề gốc rồi dùng `--cau`, hoặc dùng `mock import` với cột `part` (mục 5). `--cau 1-100` (hoặc 1–N liền nhau, N ≥ 40) là Part 1–4 theo số đề gốc, lệnh nhắc bằng ▲.
- **Khoá của mini test**: khoá ghi theo số câu của đề gốc (`1 A`, `7 B`, `101 C`) điền đúng câu. Khoá đánh số 1…N theo thứ tự câu trong đề mà đủ N câu thì lệnh **từ chối** (không đoán là số đề gốc hay thứ tự); tạo đề không kèm khoá rồi `answers <session-id> <exercise-id> <tệp-khoá> --by-position`.
- Các việc khác như đề đủ: tệp nghe theo Part, theo câu, theo đoạn (câu, đoạn phải có trong đề: `q20.mp3` với mini là lỗi), `mock cues`, `mock fill`, `verify`. Cảnh báo băng ngắn tính theo số câu nghe của đề (50 câu nghe: khoảng 23 phút).

### Thêm tệp nghe cho đề đã dựng: `mock audio`

```bash
node tools/content.mjs mock audio <session-id> <exercise-id> content/_inbox/2026-10-12/part3.mp3 content/_inbox/2026-10-12/part4.mp3 [--dry-run] [--overwrite]
```

- Xếp tên đúng như mục 2 (cùng `TA.exam.arrangeAudio`) và chép tệp đúng như `mock new`, `attach` (tên ASCII, tệp giống hệt không chép lại, tên trùng thêm `-2`; tệp nghe không vào `resources`). Nhiều tệp: theo tên. **Một tệp**: cả phần nghe khi đề chưa có âm thanh (như `mock new`; tên giống `part3` thì có ▲ nhắc); khi đề đã có băng theo Part hoặc tệp theo câu thì tên quyết định (`part3.mp3` thành băng Part 3, `q7.mp3` thành câu 7). Tên lạ: dừng, liệt kê mẫu (muốn thay cả phần nghe bằng một tệp tên tuỳ ý: `--overwrite`).
- Cập nhật `exam.listening` (`tapes` theo Part, sắp theo Part khi thêm dần; hoặc `audio` một băng liền), hoặc `questions[].audio`, `passages` (`p3-32-34`, `directions-N`), đúng như `mock new --audio` làm. Câu, đoạn, Part không có trong đề: lỗi.
- Đề đã có băng, tệp cho Part, câu, đoạn đó, hoặc khác kiểu phát (băng liền, băng theo Part, tệp theo câu): **từ chối**, liệt kê hết, không chép gì, mã thoát 1. `--overwrite` chỉ khi người học yêu cầu: băng cũ bị bỏ khỏi đề (tệp trong `tai-lieu/` giữ nguyên), mốc `cues` của băng cũ bỏ cùng băng (▲ nhắc chạy lại `mock cues`).
- `--dry-run` chỉ in; `--json`; tệp phải trong dự án (`content/_inbox/`, `tai-lieu/`), ngoài dự án cần `--ngoai-du-an` (mục 8).

### Mốc câu từ khoảng lặng: `mock cues`

```bash
node tools/content.mjs mock cues <session-id> <exercise-id> [--tape 2] [--min-silence 1.5] [--skip-intro 1] [--dry-run] [--overwrite]
```

Cho băng ETS không có bảng thời gian: tìm khoảng lặng dài từ ngưỡng (mặc định 1,5 s) trong băng, coi đoạn tiếng giữa chúng là từng câu (Part 1–2) hoặc từng đoạn hội thoại, bài nói (Part 3–4), ghi `cues` (câu đầu của mỗi màn, đúng chỗ phòng thi đặt mốc) và `cuesSource: "silence"` vào băng liền hoặc từng băng theo Part.

- Giải mã: WAV đọc thẳng; MP3 và tệp khác qua ffmpeg (nếu có trên PATH), không thì WinRT của Windows. Không giải mã được: báo rõ, mã thoát 1 (cài ffmpeg, hoặc nhập mốc tay). Chạy cục bộ, không gọi mạng.
- **Không đoán**: số đoạn tiếng phải khớp CHÍNH XÁC số màn hoặc số câu của băng (Part 3–4 băng ETS: sau đoạn hội thoại, mỗi câu hỏi cách nhau một khoảng lặng, nên số đoạn bằng số câu; công cụ tự nhận ra kiểu nào khớp và nói ra). Lệch thì **không ghi mốc nào**, in số đoạn tìm được và cần có, ngưỡng nên thử (`--min-silence`), gợi ý `--skip-intro`.
- `--skip-intro N`: bỏ N đoạn tiếng đầu **mỗi Part** làm hướng dẫn (Directions). Mặc định 0: công cụ không đoán băng có phần hướng dẫn hay không. Hay gặp: thừa đúng một đoạn và đoạn đầu dài hơn hẳn các đoạn sau (lệnh nói ra) thì thử `--skip-intro 1`; thừa đoạn ở cuối băng thì cắt băng hoặc nhập mốc tay.
- `--tape <part>`: chỉ băng Part đó (đặt ngưỡng riêng từng Part: chạy từng Part với `--min-silence` khác nhau). Băng đã có `cues` giữ nguyên trừ `--overwrite` (chỉ khi người học yêu cầu).
- Mốc suy từ khoảng lặng chưa ai nghe kiểm: nêu trong báo cáo, nhắc người học nghe thử vài mốc (chế độ Luyện). `cuesSource: "silence"` là dấu để biết mốc này do máy suy; mốc lệch thì xoá `cues`, `cuesSource` của băng đó hoặc `mock cues --overwrite` với ngưỡng khác. `--dry-run` xem trước; `--json`.

## 4. Đề là PDF/DOCX có chữ: `mock fill`

1. `mock new … --pdf <đề.pdf>` dựng khung (PDF làm đề in).
2. `node tools/content.mjs read <đề.pdf> --out .tmp/de.md` (quy trình đọc: mục 2 của `them-bai-hoc.md`; xử lý cờ ▲ của `read`). Bản lời thoại (audio script) đọc cùng cách: `read <loi-thoai.docx> --out .tmp/loi-thoai.md`; đính kèm bản gốc bằng `attach <session-id> <loi-thoai.docx> --no-resource` (vào `tai-lieu/<id>/` để `verify` đối chiếu, không vào `resources` vì lộ lời thoại trước khi làm bài).
3. `node tools/content.mjs mock fill <session-id> <exercise-id> .tmp/de.md` (`--dry-run` xem trước; `-` thay tệp để đọc từ stdin; chữ của đề và của bản lời thoại là hai tệp thì chạy hai lần, thứ tự nào cũng được). Bộ phân tích khối `101. … (A) … (B) … (C) … (D) …` (một lựa chọn một dòng, hoặc cả bốn trên một dòng; `A.`, `A)`, `(A)`; đề nhiều dòng; Part 6 `131. (A) …` chỉ có lựa chọn) điền `prompt` và `options`:
   - Part 1–2: không điền `prompt`, `options` (chữ hiện ra trước khi nghe); khối `(A)…(D)` sau số câu trong phần lời thoại (Transcript, Script, Lời thoại) thành `transcript` (câu hỏi của Part 2 rồi mỗi lựa chọn một dòng), chỉ khi số câu và số lựa chọn khớp (Part 1: 4, Part 2: 3). Số câu xuất hiện hai lần với chữ khác nhau: không chọn bản nào, đối chiếu tệp gốc.
   - **Lời thoại Part 3–4** (`transcript` của từng câu, chỉ hiện sau khi bấm "Kiểm tra"; quy ước ở mục "Part 3–4" của `them-bai-hoc.md`): lấy từ Markdown của **bản lời thoại**, không phải của đề in. Mỗi khối mở bằng dòng `Questions 32 through 34 refer to the following conversation.` (cũng `32-34`, `…talk.`, `…announcement.`, `…telephone message.`, `…conversation with three speakers.`, `…conversation and graphic.`; được mở bằng `## `) rồi các lượt nói, mỗi lượt mở bằng nhãn người nói: `M:`, `W:`, `Man:`, `Woman:`, `M-Au:`, `W-Br:`, `Speaker A:`, hoặc tên riêng `Tom:`, `Ms. Lee:`. Mỗi lượt thành một dòng, chữ nguyên văn: lượt bị ngắt dòng của bản in nối lại bằng một dấu cách; bỏ dòng trống, số trang, dòng đề `32. …` không kèm lựa chọn, Directions, `GO ON TO THE NEXT PAGE` và dấu đậm của `read`. Chữ dính liền câu tiêu đề trên cùng dòng (DOCX hay in đậm tiêu đề rồi gõ tiếp lượt đầu: `Questions 32 through 34 refer to the following conversation. M-Au: Hi, Daniel.`) được tách ra làm dòng đầu của khối, lượt đầu không mất; chú thích `(Track 40)`, `Page 17` sau tiêu đề thì bỏ. **Bài nói Part 4 không ghi nhãn người nói** (bản lời thoại có thể gõ bài nói không nhãn, vì chỉ có một người nói): khối Part 4 (câu 71–100) mở bằng `…the following talk.`, `…announcement.`, `…telephone message.`, `…broadcast.`, `…advertisement.`, `…report.`, `…tour information.`, `…excerpt from a meeting.`, `…introduction.` hoặc `…speech.` mà **không dòng nào** có nhãn người nói thì nhận là lời của một người nói: mỗi đoạn (các dòng liền nhau, ngăn bởi dòng trống; dòng bị ngắt của bản in nối lại) một dòng, chữ nguyên văn, kèm một ▲ ghi chú. Không có nhãn làm mốc nên chữ lạ của trang in dễ bị nối vào, nhất là cuối khối: liếc `last` (đuôi đoạn cuối) rồi đối chiếu bản lời thoại. Không áp dụng cho hội thoại Part 3 (`conversation`, `with three speakers`), khối kèm đồ hoạ (`talk and graphic`), tiêu đề không nói là bài nói, khối có dòng mang nhãn lẫn vào mà dòng đầu thì không, và khối có dòng lựa chọn `(A) …` không kèm số câu (câu hỏi lẫn vào chữ): những khối đó vẫn ▲ và không gán. Mọi câu của khối nhận cùng một lời thoại (như mẫu `content/examples/…-nghe-part1-4/`). Lệnh **không tạo đoạn mới**: đoạn nghe chỉ có `audio` và `image`, còn `text` của đoạn hiện ra trước khi trả lời nên lời thoại không vào đó; đoạn `p3-32-34` có sẵn (từ `mock audio`) thì giữ nguyên và chỉ nối `passage` cho câu chưa nối. Khối không có câu Part 3–4 nào của bài (đề chỉ phần đọc, số câu ngoài đề) bị bỏ qua lặng lẽ. **Không chắc thì ▲ và không gán**: số câu không khớp đề (một phần số câu của khối không có trong bài, khối trải qua hai Part, khối dài quá 5 câu, khoảng câu khác đoạn nghe đã có), khối trùng (chữ khác nhau, hoặc khoảng câu chồng nhau; trùng cùng chữ thì giữ bản đầu), khối thiếu hoặc không đọc được (không có chữ; hội thoại Part 3 hoặc khối kèm đồ hoạ mà dòng đầu không có nhãn người nói), lời thoại quá 4000 ký tự (giới hạn của schema); khi có khối đọc được, lệnh liệt kê các câu Part 3–4 còn chưa có lời thoại. Chữ lạ của trang in lẫn trong tệp (tiêu đề trang, số track, chữ của đồ hoạ ở khối `… and graphic`) không có nhãn nên bị nối vào lượt gần nhất: lệnh nhắc với khối đồ hoạ, và `--json` (MCP: `dialogues`) có `last` là đuôi lượt cuối của từng khối để liếc qua; thấy chữ lạ thì xoá khỏi Markdown rồi chạy lại với `--overwrite` (chỉ khi người học đồng ý thay lời thoại vừa điền). Câu đã có `transcript` giữ nguyên (`--overwrite` chỉ khi người học yêu cầu). Không bao giờ tự viết hay sửa lời thoại: thiếu thì hỏi người học bản lời thoại. `verify` đối chiếu từng dòng của `transcript` (cả lời đọc Part 1–2) với mọi tệp gốc của buổi (bước 2 và 5).
   - Khối thiếu lựa chọn (Part 2 cần 3, còn lại 4) bị bỏ và liệt kê kèm dòng trong tệp: đối chiếu tệp gốc rồi điền tay hoặc nhờ người học.
   - Chữ đã có (`prompt`, `options`, `transcript`, `passage`) thì **giữ nguyên**; `--overwrite` chỉ khi người học yêu cầu. Không bao giờ đụng `answer`.
   - Lựa chọn bị đậm, gạch chân, tô sáng, chữ màu: lệnh chỉ ghi chú "có thể là đáp án"; chỉ coi là đáp án khi tài liệu đánh dấu rõ và nhất quán, và đưa vào bằng `answers`.
   - Đoạn văn Part 6–7: `passages[]` (id `p6-131-134`, `text` nguyên văn kể cả chỗ trống `(131) ___`; bỏ dòng Directions, `GO ON TO THE NEXT PAGE`, chú thích trang của `read`) và `passage` của các câu, tách theo dòng `Questions 147–148 refer to the following …` (mỗi dòng mở một nhóm tới dòng kế tiếp hoặc `PART n`; Part 6 cần chỗ trống đánh số `(131) ___`, `131. ___` nằm trong khoảng câu của nhóm; Part 7 đoạn kép, ba: một passage, tách văn bản bằng tiêu đề, xem bullet kế). Tệp không có dòng `Questions … refer to` nào: chỉ nhận vùng chữ (ngăn bởi khối câu hỏi, dòng `PART`) có ≤ 4 chỗ trống đánh số liền nhau. **Mơ hồ thì cảnh báo ▲ và không gán** (hai nhóm tranh một số câu, chỗ trống ngoài khoảng, nhóm trải hai Part, vùng nhiều chỗ trống không tách được, nhóm không chữ, đoạn quá 8000 ký tự, tiêu đề `### Văn bản k` sai): làm tay theo `content/examples/…-doc-part6-7`, thêm dòng `Questions … refer to` vào Markdown, hoặc để PDF làm đề in. Câu đã có `passage`, đoạn đã có chữ: giữ nguyên (`--overwrite` chỉ khi người học yêu cầu).
   - **Đoạn kép, đoạn ba Part 7** (`Questions 176-180 refer to the following e-mail and invoice.`): `read` không biết chỗ một văn bản kết thúc, nên **người học hoặc trợ lý đánh dấu chỗ tách** trong Markdown bằng dòng `### Văn bản 1`, `### Văn bản 2`… (thêm tên sau dấu hai chấm nếu muốn: `### Văn bản 2: Invoice`; `##`, `Van ban`, dấu `-` hoặc `.` thay dấu hai chấm cũng nhận) ngay trước chữ của từng văn bản, trong khối của nhóm; chỉ đánh dấu khi đã đối chiếu tệp gốc, không đoán chỗ tách. Lệnh vẫn lưu **một passage** (đúng quy ước schema, `###` hiện thành tiêu đề và `---` thành đường kẻ trong quiz, phòng thi, không phải sửa mã ứng dụng), dựng `### Văn bản 1: E-mail`, dòng trống, chữ, `---` có dòng trống hai bên, `### Văn bản 2: Invoice`, dòng trống, chữ…; mọi câu của nhóm trỏ passage đó. Đường kẻ tự đặt ở đầu hoặc cuối một văn bản bị bỏ (không nhân đôi), nên đưa lại chữ của passage đã dựng vào Markdown cho cùng kết quả. Tiêu đề phải là Văn bản 1, 2, 3… liên tục, có từ hai tiêu đề trở lên, không có chữ trước tiêu đề đầu và mỗi văn bản có chữ; sai thì ▲ và không gán đoạn đó. Nhóm có nhiều văn bản (`… e-mail and invoice`) mà chưa đánh dấu thì ▲ nhắc cách đánh dấu; đoạn đã điền theo kiểu cũ (một mạch) muốn tách thì thêm tiêu đề rồi chạy lại với `--overwrite` (chỉ khi người học đồng ý thay chữ đoạn đã có).
4. Còn câu trống mà đề không có `exam.paper`: validator báo lỗi cho tới khi điền hết hoặc thêm PDF. Điền dở dang thì **giữ PDF làm đề in**.
5. `node tools/content.mjs verify <session-id>`: đối chiếu chữ đã điền (đề, lựa chọn, đoạn văn, lời thoại) với tệp gốc trong `tai-lieu/` (bắt buộc khi có tệp gốc). Lời thoại không có trong tệp gốc nào của buổi (thường vì chưa đính kèm bản lời thoại): ▲ kèm lệnh `attach … --no-resource`; chạy lại `verify` sau khi đính kèm. PDF scan, ảnh: `render` rồi chép nguyên văn vào `.tmp/transcribe/` như mục 2 của `them-bai-hoc.md`, không điền từ trí nhớ.
6. Câu nghe có âm thanh mà không có lời thoại: màn Xem lại có nút "Nhờ máy chép lời thoại" (`POST /api/mock/transcribe`, cần bộ máy Nói & Viết và mô hình nghe chữ đã tải). Chữ máy chép chỉ nằm ở lớp phủ `ex.scriptDrafts` của người học, **không** vào `session.json`; không dùng nó làm `transcript` hay đáp án. Muốn có lời thoại thật: điền theo mục này.

## 5. `mock import`

```bash
node tools/content.mjs mock import docs/mau/de-thi.csv --date 2026-10-12 --title "Đề tự soạn" --dry-run
```

- **Bảng** (`.xlsx` sheet đầu đang hiện có cột `no`; `.csv` dấu `,` `;` hoặc tab; `.txt` cùng dạng): mẫu `docs/mau/de-thi.csv` và `de-thi.xlsx`. Cột: `no, part, answer, start, end, prompt, A, B, C, D, explain, transcript, passage, audio, image` (`no` bắt buộc; `part` mặc định theo số câu). Câu Part 1–2: lời đọc (A)–(D) vào `transcript`, không vào `options`. Câu Part 6–7: `passage` là chữ đoạn văn; hàng nào cùng chữ `passage` thì dùng chung một đoạn. `start`: giây (`75`, `1:15`) trong một tệp nghe liền (`--audio` một tệp) hoặc băng theo Part, thành `cues`. `audio`, `image`: đường dẫn tương đối theo thư mục của bảng (hoặc URL `https://`), chép vào `tai-lieu/<id>/`; không dùng cùng `--audio`.
- **Aiken** (`101. Đề` / `A. …` / `B. …` / `ANSWER: C`; số câu ở đầu dòng đề). **GIFT** tối thiểu (`::101:: Đề { =đúng ~sai ~sai ~sai }`; không nhận đúng/sai `{T}`, ghép cặp, số).
- Đáp án **chỉ** lấy từ chỗ tài liệu ghi (cột `answer`, dòng `ANSWER:`, dấu `=`) hoặc `--key`; ô trống là `null`. Khoá `--key` khác đáp án đã ghi trong bảng: lỗi, không ghi gì.
- Có lỗi ở bất kỳ hàng nào: in từng lỗi theo dòng và **không ghi gì**.
- Đề nhập có câu trống mà không có tệp nghe, PDF: lệnh nói trước (▲ `câu … chưa có chữ, âm thanh hay ảnh …`) là validator sẽ báo lỗi; thêm `--audio`, `--pdf` hoặc điền chữ.
- Bảng tối đa 8 MB (đề 200 câu chỉ vài chục KB; XLSX còn có trần giải nén riêng); lỗi đọc XLSX báo bằng lời tiếng Việt, không văng lỗi lạ.
- **Trên trang `#/mock/new`** (Nhip.cmd): người học thả bảng ở bước 2 như các tệp khác; trang gửi vào `content/_inbox/<ngày>/` rồi `POST /api/mock` với `files[].role` `"table"`, máy chủ gọi đúng `importMock` (cùng lõi với lệnh này; một bảng; không kèm `parts`, `cau`: số câu, Part, đáp án theo bảng). Gửi xong trang đọc thử ngay (`dryRun`) và hiện số câu đọc được hoặc từng lỗi, rồi mới tạo. Khác lệnh: mọi tệp (kể cả tệp mà cột `audio`, `image` của bảng trỏ tới, theo thư mục của bảng) chỉ nhận trong `content/_inbox/`; câu chưa có chữ, âm thanh hay ảnh mà đề không có PDF thì máy chủ **từ chối** (lệnh chỉ ▲), để không để lại buổi mà `validate` báo lỗi; cột `audio`, `image` dùng với tệp nghe, ảnh thả riêng thì lỗi "chọn một" (làm bằng lệnh hoặc trợ lý). Tệp chữ `.txt`, `.md`, `.csv` thả vào trang được đoán theo nội dung: có cột `no` cùng cột khác, dòng `ANSWER:` (Aiken) hoặc `{ = ~ }` (GIFT) là bảng, còn lại là khoá đáp án đọc tại chỗ (không gửi lên máy chủ).
- **Qua MCP**: `nhip_create_mock` có `table` (bảng trong `content/_inbox/` hoặc `tai-lieu/`) chạy đúng lệnh này; không kèm `parts`, `cau`, `images` (ảnh theo cột `image`); `audio`, `pdf`, `key`, `docPhut` dùng như lệnh. Bảng có hàng lỗi: báo người học từng hàng, không tự sửa chữ đề hay đáp án trong bảng.

## 6. Khoá đến sau

`node tools/content.mjs answers <session-id> <exercise-id> <tệp-khoá> [--by-position]` như `them-bai-hoc.md` mục 6 (không ghi đè đáp án đã có nếu thiếu `--overwrite`; hỏi người học khi xung đột). Khoá đánh số 1–100 cho đề chỉ phần đọc (101–200), hoặc đánh số theo thứ tự câu trong đề (mini test): `--by-position`. Đáp án trợ lý tự giải (chỉ khi người học nhờ): `--source tro-ly`, không bao giờ `tai-lieu`. Người học đã làm đề: ứng dụng báo "Có đáp án mới", người học bấm "Chấm lại theo đáp án mới".

## 7. Kiểm tra và báo cáo

- `npm run build` (0 lỗi), `node tools/content.mjs verify <session-id>` khi có tệp gốc, `node tools/content.mjs clean`. `npm run build` đã build `data/content.js`: mở ứng dụng bằng Nhip.cmd thì ứng dụng tự nạp đề, mở bằng `index.html` thì tải lại (F5).
- Báo cáo theo mẫu mục 8 của `them-bai-hoc.md`, với dòng đề thi thử:

```
Đề thi thử: "ETS 2024 Test 1" (content/sessions/2026-10-12-de-thi-ets-2024-test-1/, bài de-thi-ets-2024-test-1), 200 câu.
  Dựng bằng: mock new · nghe: băng theo Part (part1–part4.mp3) · đề in: de-thi.pdf
  Cấu trúc (chỉ khi khác 200 câu): mini test --parts mini, 100 câu (Nghe 50, Đọc 50), phần Đọc 35 phút; điểm ước tính quy theo tỉ lệ.
  Mốc câu: mock cues, 3/4 băng khớp (suy từ khoảng lặng, chưa nghe kiểm: nhắc nghe thử); Part 1 lệch (26 đoạn, cần 25): người học bấm Next ở băng đó.
  Đáp án: 187/200 (nguồn: khoa.txt của sách); thiếu câu 188–200, không đoán.
  Chữ đề: chưa điền (phòng thi dùng PDF làm đề in) / đã điền 98/100 câu Part 5–7 bằng mock fill, bỏ 2 khối thiếu lựa chọn (câu 118, 142).
  Lưu ý còn giữ: … (lý do)
Cách làm: Bài tập → "Vào phòng thi" (Thi thật hoặc Luyện).
Cần bạn trả lời: câu 188–200 chưa có đáp án: bạn có khoá không?
```

## 8. Không hỏi được (`claude -p`, agent con, tác vụ hẹn giờ)

Không làm: đoán tệp nghe nào là Part nào, dùng `--ngoai-du-an`, đổi đáp án đã có, `mock fill --overwrite`, `mock audio --overwrite`, `mock cues --overwrite`, xoá tệp hộp thư, gọi mạng (`mock cues` chạy cục bộ nên dùng được; đừng chỉnh `--min-silence`, `--skip-intro` để ép số đoạn khớp mà không có căn cứ). Làm hết phần chắc chắn (`mock new` với tệp đã nhận dạng được, `--dry-run` cho phần còn lại), ghi từng câu cần hỏi vào "Cần bạn trả lời".

## 9. Gói zip để cài sang máy khác

Khi người học đã có một buổi đề trên máy (ví dụ mười đề ETS) và muốn **một tệp zip để cài lại hoặc chép sang máy khác**, làm giống gói sách 4800 từ (`tools/visual-dict.mjs pack` → nút Nhập gói sách). Không đưa zip vào git, không đưa vào `npm run package`, không đăng lên mạng.

```bash
node tools/content.mjs exam-pack --session <id-buổi>
node tools/content.mjs exam-pack --session 2026-12-12-de-thi-ets-2026 --out "E:/ocar/tai-lieu/goi-de-ets-2026.zip"
```

- Mặc định ghi `.tmp/goi-de-<id>.zip` (lệnh `clean` xoá `.tmp/`). Người học đã có chỗ giữ gói sách (cạnh `goi-sach-visual-toeic-*.zip`) thì `--out` vào đúng chỗ đó và nói đường dẫn trong báo cáo.
- Zip chỉ gồm `nhip-goi-de.json`, `session.json`, `lesson.md` (nếu có) và những tệp nghe, ảnh, PDF mà đề trong `session.json` đang dùng (`tai-lieu/<id>/…`; PDF là đề in `exam.paper`). Tệp chỉ nằm trong `resources` mà đề không dùng thì không vào gói; lệnh và ứng dụng in tên các tệp bị bỏ.
- Cùng lệnh cho mọi buổi đã dựng xong (mục 1–7), không chỉ một bộ ETS. Nhận `wav`, `mp3`, `m4a`, `png`, `jpg`, `webp`, `pdf` (kiểm đúng nội dung PDF); loại khác làm lệnh từ chối cả gói. Nhịp từ 2.7.2 trở về trước không nhập được gói có PDF. Người học tự xuất: thẻ đề → **⋯** → **Xuất gói** → **Tải gói .zip** (`POST /api/exam-pack/export`, cùng lõi với lệnh).
- Cài: mở Nhịp bằng biểu tượng **Nhịp TOEIC** (không phải `index.html`) → **Đề & sách** → **Thêm** → **Nhập gói .zip**. Máy chủ giải vào `content/sessions/<id>/` và `tai-lieu/<id>/`, rồi `build`. Trước khi gửi, ứng dụng so gói với bản đang có (`POST /api/packs/check`, `tools/lib/pack-info.mjs`) và nói mới, giống hệt, mới hơn hay cũ hơn; đóng gói lại thì tăng ngày tạo nên bản mới được nhận ra. Buổi cùng mã đã có thì đổi tên thành `content/sessions/_cu-<ngày-giờ>-<id>/` và `tai-lieu/_cu-…` (thư mục `_` không vào bản build); người học tự xoá ở **Cài đặt** → **Dữ liệu**.
- Nhập lại (cập nhật, cài đè) vào buổi đã có: gói là bản chính, nhưng câu mà gói để trống `explain`, `transcript` hay `answer` còn máy đã có thì giữ phần của máy (lời giải AI viết sau khi đóng gói không mất); gói khác đáp án thì theo gói, thông báo nêu số câu (ứng dụng báo chấm lại). Bài chỉ có trên máy không vào bản mới, nằm trong `_cu-…`. Tiến độ học ở `du-lieu/` không bị đụng; mã bài, mã câu phải giữ nguyên giữa các lần đóng gói.
- Không hỏi được: vẫn chạy `exam-pack` nếu buổi đã có trên máy; không tự nhập đè buổi của người học bằng zip. Ghi đường dẫn zip vào báo cáo.

## 10. Hoàn thiện bộ đề có sẵn: lời thoại, lời giải (chuẩn cho mọi AI)

Dùng khi một buổi đề đã dựng xong (mục 1–7, ví dụ `2026-12-12-de-thi-ets-2026`: 10 đề, 2000 câu) nhưng còn thiếu lời giải hoặc lời thoại. Mọi AI (Claude Code, Codex, Claude Desktop qua MCP, agent con) làm theo đúng khuôn dưới đây; khuôn lấy từ mẫu `content/examples/2026-10-02-vi-du-nghe-part1-4/` và `…-vi-du-de-thi-thu/`. Không đổi `answer`, `id` bài, `id` câu, tên thư mục; không sửa tay `data/content.js`.

**Lời thoại** (`transcript`, chỉ câu Listening; chữ tiếng Anh nguyên văn bản lời thoại, không dịch, không kèm từ vựng, tối đa 4000 ký tự):

| Part | Khuôn |
| --- | --- |
| 1 | `(A) …\n(B) …\n(C) …\n(D) …`, mỗi lựa chọn một dòng |
| 2 | câu hỏi/câu nói một dòng, rồi `(A) …\n(B) …\n(C) …`; không ghi nhãn người nói |
| 3 | mỗi lượt nói một dòng `**M-Au:** …`, `**W-Br:** …`; nhãn đúng như sách in (`M-Cn`, `W-Am`…; sách in `M1`/`M2`, `W1`/`W2`, `M`, `W` thì giữ đúng nhãn đó, không đoán giọng); mọi câu của đoạn cùng một lời thoại |
| 4 | như Part 3: dòng đầu có nhãn người đọc (`**W-Am:** …`), mỗi đoạn văn một dòng |

Sách đánh số câu ngay trước chỗ chứa đáp án thì giữ dấu đó dạng `**[33]**` (chỉ khi sách có, không tự đoán): phần đáp án tô số đó cho đúng câu đang xem. Lời thoại mở sẵn ở câu đầu đoạn, câu sau ghi "giống câu 32".

**Lời giải** (`explain`, tiếng Việt, Markdown đơn giản, 1–4 câu): vì sao đáp án đúng, vì sao lựa chọn nhiễu sai. Trích cụm then chốt bằng *nghiêng*, nhấn ý bằng **đậm**. Theo Part:

- Part 1: tranh có gì, chỗ sai của từng lựa chọn nhiễu (sai hành động, vật không có trong tranh).
- Part 2: dạng câu hỏi (Wh-, Yes/No, gợi ý…) và vì sao câu đáp hợp; bẫy lặp âm, lặp từ.
- Part 3–4: trích lượt nói chứa đáp án (chỗ có dấu `[n]`) và cách diễn đạt lại trong lựa chọn đúng.
- Part 5: điểm ngữ pháp hoặc từ loại, dấu hiệu trong câu.
- Part 6: ngữ cảnh câu trước/sau trong đoạn; câu chèn thì nêu câu nối.
- Part 7: câu dẫn chứng trong đoạn (trích ngắn), câu hỏi NOT/suy luận thì nêu từng chỗ.

Không tự chọn hay đổi đáp án (mục 6 và `them-bai-hoc.md`). Câu chưa có đáp án thì không viết lời giải. Đáp án trợ lý (`answerSource: "tro-ly"`) giữ tiền tố trợ lý, lệnh tự thêm.

**Cách làm** (lệnh `explain`, không sửa tay `session.json` 2000 câu):

```bash
node tools/content.mjs explain 2026-12-12-de-thi-ets-2026 de-thi-ets-2026-test-1 --missing --parts 5 --out .tmp/giai-thich/t01-p5.md
# viết .tmp/giai-thich/t01-p5.txt: mỗi câu mở bằng "101: …" (dòng sau không có số thuộc câu đó)
node tools/content.mjs explain 2026-12-12-de-thi-ets-2026 de-thi-ets-2026-test-1 .tmp/giai-thich/t01-p5.txt
npm run build
```

- Qua MCP (không có terminal): `nhip_get_session` với `view: "explain"`, `exerciseId` và `parts` (kết quả dưới 8000 ký tự, đề 200 câu thì chia theo Part), rồi `nhip_set_explain`; cùng luật (không ghi đè, câu chưa có đáp án bị từ chối). Bài thi thử dạng phiếu (câu chỉ có đáp án, không có đề/lựa chọn): view báo "không có đề", đọc đề từ PDF/ảnh (`nhip_read_material` hoặc `nhip_fill_mock`) trước khi viết, đừng đoán.
- Tệp `--missing` liệt kê câu có đáp án mà chưa có lời giải: đề, lựa chọn, đáp án, lời thoại (in một lần mỗi đoạn), đoạn văn Part 6–7.
- Lệnh chỉ điền câu chưa có lời giải; câu đã có thì giữ (`--overwrite` chỉ khi người học yêu cầu). In số câu còn thiếu.
- Chia việc nhiều agent: mỗi agent một đề và một nhóm Part, **chỉ viết tệp `.txt`** trong `.tmp/giai-thich/`; người điều phối chạy lệnh ghi **lần lượt** (hai lệnh ghi cùng lúc vào một `session.json` sẽ mất phần của nhau), kiểm thử một tệp trước khi giao hàng loạt.
- Tiến độ: `npm run validate` đếm ▲ `có đáp án nhưng chưa có "explain"`. Xong thì `exam-pack` lại (mục 9) để gói zip có lời giải mới.
