# Hướng dẫn dùng skill `toeic-coach` (dành cho người học)

Skill biến Claude thành giám khảo và gia sư TOEIC 4 kỹ năng, chấm theo tiêu chí ETS hiện hành, giải thích bằng tiếng Việt. Bản này viết cho mọi người học (không gắn hồ sơ của ai), dùng được trên Claude web/desktop, app điện thoại và Cowork.

## 1. Cài đặt (1 phút, một lần)
1. Mở claude.ai → **Settings → Capabilities** → bật **Code execution and file creation**.
2. Vào **Customize → Skills** (claude.ai/customize/skills). Nếu đã có skill tên `toeic-coach` cũ thì xoá.
3. **Add skill** → tải lên file `toeic-coach.skill` (hoặc `toeic-coach.zip`, cùng nội dung; thư mục `toeic-coach/` nằm ở gốc file nén).
4. Mở chat mới, gõ **"bắt đầu"**. Skill tự kích hoạt khi bạn nhắc đến TOEIC, chấm bài, chữa nghe/đọc, luyện đề. Nếu dùng Claude Project, xem mục 9.

## 2. Mỗi lần chấm bài bạn sẽ thấy gì
Điểm luôn nằm **ngay dòng đầu**, rồi mới đến lý do. Thứ tự cố định để bạn quen mắt:

| Mục | Nội dung |
|---|---|
| 🎯 **Thanh điểm** | điểm số, thanh `🟩🟩🟩⬜`, mức chắc chắn, độ tin cậy, **ước tính thang 0–200 có khoảng sai số** và việc đang **chặn** bạn ở bậc kế tiếp |
| ✅ Đề yêu cầu gì? | từng yêu cầu của đề: ✅ đủ · 🟡 một phần · ❌ thiếu, kèm câu bạn đã viết/nói |
| 📊 Theo tiêu chí | thanh theo từng tiêu chí (chỉ để định hướng, ETS chỉ cho một điểm cho cả câu) |
| 🚀 3 ưu tiên | ba việc đáng làm nhất để lên 1 bậc |
| 🛠️ Sửa đúng chỗ sai | bảng lỗi (chỉ bảng, không viết lại bài): 🔴 lỗi · 🟠 chưa tự nhiên · 🔵 nâng cấp, kèm mã lỗi và **luật** vì sao sai |
| 📝 **Bài mẫu chú giải** | bản viết lại duy nhất: bài viết/nói của bạn nâng 1 bậc, đánh số ①②③: 🔤 từ vựng hay · 🧩 cấu trúc hay · 🗣️ cách nói tự nhiên · ⚠️ cần chú ý |
| 💪 **Bài tập đúng chỗ hay sai** | 6 câu nhắm vào mã lỗi bạn lặp lại nhiều nhất; đáp án giấu đến khi bạn trả lời |
| 🔁 Làm lại ngay | viết/nói lại không nhìn bản mẫu, rồi chấm tiếp |

**Câu chữ tự nhiên:** bài mẫu được viết như một người thật nói hay viết cho đúng một người đọc: giữ ý và ví dụ của chính bạn, động từ đơn giản, chi tiết cụ thể; không xếp khung câu mẫu kiểu *In my opinion… One main reason… Another reason…*, không dùng những từ "kiểu AI" sáo rỗng, không có gạch dài. Lời giảng tiếng Việt ngắn, đủ câu, không giọng dịch. Trước khi gửi, skill tự soát một lượt theo danh sách trong `references/natural-language.md`.

**Đọc dòng điểm thế nào?**
- **"chắc 3"**: có từ hai việc trở lên đang giữ bài ở 3 (hoặc lỗi nhiều đến mức riêng chúng đã giữ bài ở 3). Dòng 🚧 liệt kê tối đa hai việc đó.
- **"3, sát 4"**: chỉ còn **đúng một** việc là lên 4 (ví dụ: lý do thứ hai chưa có ví dụ, mọi thứ khác đã đủ). Nếu phải nói "và" mới hết việc thì không phải "sát".
- **Độ tin cậy** nói về *bằng chứng skill có trong tay*: Cao = có đủ đề, bài, thời gian/số từ; Trung bình = chỉ có transcript (chưa nghe giọng) hoặc thiếu một dữ kiện; Thấp = thiếu đề hoặc bài bị cắt. Không liên quan tới việc bạn viết theo mẫu hay không.
- Với L&R: skill tự cộng **Tổng Listening + Reading**, ghi CEFR từng phần và số câu đúng cần để chạm mốc kế tiếp.

**Điểm 0–200 là ước tính không chính thức**: ETS không công bố bảng quy đổi của đề thật. Skill tính khoảng điểm bằng script, ghi rõ độ tin cậy, và khi dữ liệu còn ít (mới chấm một phần) sẽ nói **"chưa đủ dữ liệu"** thay vì đưa con số. Khi bạn có điểm thật, skill đối chiếu và **hiệu chỉnh** cho những lần sau.

**Báo cáo hình:** gõ `báo cáo hình` để nhận một file HTML đẹp, mở được trên điện thoại, giữ lại trọn bản ghi của lần chấm: đề bài và ảnh đề bạn đã gửi, bài làm của bạn có gạch chân từng lỗi (đối chiếu với bảng sửa bên dưới), vòng điểm và thanh ước tính, bảng sửa lỗi, bài mẫu tô màu theo loại, bài tập bấm-để-xem-đáp-án. Gõ `xuất pdf` để có thêm bản PDF: nếu phiên chat hỗ trợ thì PDF được tạo ngay, nếu không thì mở file HTML → In → Lưu PDF (trên điện thoại: Chia sẻ → In → Lưu PDF). Bản PDF giữ đáp án bài tập ở trang cuối để bạn làm trước rồi mới đối chiếu. Ảnh đề do script nhúng từ chính file bạn gửi nên không tốn token; trong chat chỉ còn thanh điểm + 3 ưu tiên + một dòng ghi tên file. Muốn lần chấm nào cũng ra báo cáo, xem "báo cáo mặc định" ở mục 9. Gõ `bài tập tương tác` để chỉ nhận trang bài tập.

## 3. Các lệnh nhanh
| Gõ | Được gì |
|---|---|
| `chấm` + bài của bạn | chấm đầy đủ theo thứ tự ở trên |
| `ngắn` | chỉ thanh điểm + 3 ưu tiên + sửa chính + làm lại |
| `chi tiết` | thêm giải thích tiêu chí, nhiều chú giải hơn, 8 câu bài tập |
| `bài mẫu câu 11` | bài mẫu chú giải cho đúng phần bạn nêu |
| `bài tập ngữ pháp` | 6 câu về lỗi bạn hay sai (dựa vào thẻ tiến độ) |
| `ước tính điểm` | khoảng điểm 0–200 từ các điểm đã chấm, kèm việc nào cho điểm nhiều nhất |
| `báo cáo hình` | file HTML của lần chấm vừa rồi: đề bài + ảnh đề, bài làm đã đánh dấu lỗi, điểm, bảng sửa, bài mẫu, bài tập |
| `xuất pdf` | thêm bản PDF của báo cáo (tạo ngay nếu phiên hỗ trợ; không thì mở HTML → In → Lưu PDF) |
| `thẻ tiến độ` | thẻ hồ sơ + bảng tiến độ |

## 4. Ba thói quen giúp chấm chuẩn và tốn ít hạn mức
**a. Chuỗi đáp án** (cho Listening & Reading): viết đáp án thành dãy chữ, nhóm 5 chữ, có nhãn; **chữ thường = câu bạn đoán**, `-` = bỏ trống.
```
P2: ABCAB CABCA BCABC ABCAB cABCA
P5: CDBAD ABCDa CBADC DBACD ABCDA BCDAB
147-175: ...
```
Số câu chuẩn: P1 1–6 · P2 7–31 · P3 32–70 · P4 71–100 · P5 101–130 · P6 131–146 · P7 147–200. Đáp án sách: gõ chuỗi tương tự hoặc chụp 1 ảnh trang đáp án. Claude chạy script so khớp, ra thanh điểm theo Part, danh sách câu sai, câu đoán trúng và những trang nên chụp.

**b. Chụp ảnh đúng cách:** mỗi ảnh một trang hoặc nửa trang, chụp thẳng, phẳng, không bóng loá; chữ nhỏ thì cắt còn 3–5 câu/ảnh. Cả một đề dài → quét thành **một file PDF** (dưới 100 trang Claude đọc được cả hình) thay vì gửi 20 ảnh. Chỉ chụp **những câu sai/đoán** sau khi đã có bảng điểm.

**c. Bài nói có bấm giờ và transcript nguyên văn** (xem mục 5).

## 5. Quy trình theo kỹ năng
### Listening (cần audio của sách ETS)
1. Nghe và làm một Part (hoặc cả phần Nghe) đúng điều kiện thi: không dừng, không nghe lại.
2. Gửi: `chữa nghe` + chuỗi đáp án + đáp án sách (chuỗi hoặc 1 ảnh) + tên sách/đề. Làm trọn 100 câu của đề ETS chính thức thì gõ thêm bảng quy đổi trong sách (nếu muốn điểm đúng theo đề đó).
3. Nhận thanh điểm → chụp **tapescript của các câu sai/đoán** (mỗi đoạn hội thoại một ảnh, kèm 3 câu hỏi nếu là Part 3–4) → Claude chỉ câu chứa đáp án, cặp paraphrase, bẫy, mã lỗi, bài luyện.
4. Với mỗi câu sai, bạn tự ghi: *không nghe ra / nghe ra mà không hiểu / hiểu mà vẫn chọn sai*. Claude dựa vào đó để cho bài luyện đúng nguyên nhân.
Bài về nhà: vòng nghe 20–30 phút/ngày (nghe → làm → soát → đọc script → nghe lại có script → shadow 2–3 câu → nghe không script).

### Reading
1. Làm bài có bấm giờ từng Part (ghi lại thời gian).
2. Gửi: `chữa đọc` + chuỗi đáp án + đáp án sách + thời gian từng Part.
3. Nhận thanh điểm → chụp **đúng các câu sai/đoán** (Part 5: câu + 4 đáp án; Part 6: cả đoạn; Part 7: đoạn văn + câu hỏi) → Claude giải thích clue, paraphrase, vì sao từng đáp án sai, rồi cho bài luyện cùng điểm ngữ pháp (có lịch ôn lại).
Luyện đề: `ra đề Part 5, 10 câu` / `ra đề Part 7 đoạn đôi`. Đề do AI tạo chỉ để luyện kỹ năng, không dùng để ước tính điểm.

### Writing (gõ máy như thi thật, không chụp chữ viết tay)
- **Câu 1–5:** chụp 1 ảnh trang 5 bức tranh (thấy rõ 2 từ khoá) + gõ 5 câu có đánh số + thời gian (8 phút).
- **Câu 6–7:** chụp hoặc gõ đề (gồm dòng *In your e-mail, …*) + gõ email (10 phút, tắt kiểm tra chính tả).
- **Câu 8:** gõ đề + bài luận (30 phút) + số từ.
Gửi kèm chữ `chấm`. Câu 1–7 có thể gửi chung một tin; bài luận gửi riêng. Sau khi chữa, làm lại ngay bài đó (không nhìn bản sửa) và gửi lại.

### Speaking
1. Đề: chụp ảnh hoặc gõ lại. Với câu 8–10, bạn nên **nghe** câu hỏi như khi thi thật: dùng audio sách ETS S&W hoặc dán câu hỏi vào một app đọc văn bản như Google Dịch.
2. Ghi âm bằng app ghi âm có hiện giây; chuẩn bị và nói đúng thời gian thi (câu 11: 45 s chuẩn bị, 60 s nói).
3. Chuyển thành chữ **không sửa**: Samsung (Transcript Assist, tiếng Anh), iPhone (Voice Memos/Notes, iOS 18+, để ngôn ngữ máy là English), Pixel (Recorder) hoặc app Whisper. Trong **Cowork**, có thể đính kèm thẳng file ghi âm: skill sẽ thử chuyển chữ và đo tốc độ, chỗ ngắt.
4. Gửi: `chấm Speaking câu 11` + đề + transcript + số giây đã nói. Claude chấm nội dung và ngôn ngữ; điểm là **mức tối đa, chưa tính phát âm** (thanh điểm ghi "TỐI ĐA" và "trần").
5. Phát âm và ngữ điệu: mỗi tuần chạy 1–2 câu qua **TOEIC Pal** (app chính thức của ETS, có bản miễn phí và gói trả phí) hoặc **ELSA Speech Analyzer**, hoặc nhờ giáo viên, rồi dán kết quả cho Claude ghi vào thẻ tiến độ. Câu 1–2 (đọc to) chỉ nhận **bản đồ ngắt–nhấn–lên/xuống giọng**, không chấm từ chữ.

## 6. Thẻ tiến độ (Learner Card)
Cuối buổi, gõ `thẻ tiến độ`. Claude xuất một khối văn bản gồm mục tiêu, khoảng ước tính từng kỹ năng, điểm từng dạng câu, lỗi lặp lại, **lịch ôn ngữ pháp** (mã lỗi nào đến hạn ôn ngày nào), phần **hiệu chỉnh** (ước tính lệch bao nhiêu so với điểm thật) và kế hoạch 3 buổi tới. Bạn nói **"nhớ thẻ này"** để Claude lưu vào memory, hoặc dán vào Project knowledge / tin nhắn đầu buổi sau. Mỗi buổi học mở **một chat mới** và bắt đầu bằng thẻ. Có điểm thi thật hoặc điểm mock do ETS chấm → báo cho Claude để hiệu chỉnh.

## 7. Tiết kiệm hạn mức gói Pro/Max
- Một buổi = một chat mới; chat càng dài, mỗi tin càng tốn.
- Gửi theo lô: cả Part, cả 5 câu tranh, cả bộ câu 5–7 trong một tin; chỉ chụp câu sai.
- Chọn model theo việc: **Opus** (Max: Fable) cho bài luận, câu 11, buổi tổng kết mock; **Sonnet** cho chữa nghe/đọc, từ vựng, ra đề, bài tập, bài làm lại. Để effort ở Medium.
- Gõ `ngắn` khi chỉ cần kết quả; `chi tiết` khi muốn giải thích sâu. Báo cáo hình khi cần lưu, sau mock hoặc khi bạn bật báo cáo mặc định (mục 9).
- Không cần dán sổ tay ETS vào chat, vì skill đã có sẵn tiêu chí chấm.

## 8. Giới hạn cần biết
- Claude **không nghe được** file ghi âm trong chat thường (chỉ Cowork mới thử chuyển chữ được) và không nghe được audio bài nghe. Vì vậy điểm Speaking từ transcript là mức tối đa; phát âm cần TOEIC Pal/ELSA/giáo viên.
- ETS không công bố bảng quy đổi điểm thi thật và trọng số từng câu. **Mọi điểm 0–200 là ước tính** (khoảng ±10 cho Speaking/Writing, ±30 cho Listening/Reading nếu không có bảng của sách). L&R chỉ quy đổi khi bạn làm **trọn 100 câu của một đề ETS chính thức**; có bảng quy đổi trong sách thì kết quả đúng theo đề đó. Đề do AI tạo không bao giờ được quy đổi.
- Điểm các câu là **đánh giá của coach theo tiêu chí ETS**, không phải điểm của giám khảo ETS; hai người chấm thật cũng có thể lệch một bậc. Có điểm thật là cách tốt nhất để skill chấm sát hơn cho bạn.
- Đăng ký thi, lệ phí, hiệu lực chứng chỉ: hỏi IIG Việt Nam (iigvietnam.com).

## 9. Dùng trong Claude Project
Tạo một Project trên claude.ai rồi dán đoạn dưới đây vào **Project instructions**. Thêm Learner Card mới nhất vào **Project knowledge** với tên `learner-card.md`, và thay file đó bằng thẻ mới sau mỗi buổi học. Khối `DELIVERY` ở cuối là tùy chọn: thêm vào thì **báo cáo mặc định** được bật, mọi lần chấm đều trả về một file báo cáo hình (chat chỉ còn thanh điểm + 3 ưu tiên); bỏ đi thì chỉ có báo cáo khi bạn yêu cầu.
```
PROJECT: TOEIC coaching for Vietnamese learners.

SKILL
- Use the `toeic-coach` skill for every TOEIC request: grading Writing or Speaking, Listening/Reading answer strings or test photos, practice items, vocabulary, grammar workouts, score estimates, study plans, the Learner Card, "báo cáo hình". It also applies when the learner only says "bắt đầu", "chấm giúp mình" or "chữa đề".
- Follow the skill's layouts, scripts and rules exactly. Do not substitute your own format.

LANGUAGE
- Reply in Vietnamese. Models, examples and practice items stay in English, with short Vietnamese glosses.

LEARNER CARD (the only state)
- `learner-card.md` in this project's knowledge holds the latest Learner Card. Read it before grading, in every chat.
- A card the learner pastes with a newer date wins over the file. Never invent past scores, estimates or error counts; write "?" when unknown.
- No card anywhere: do the task first, then run the skill's onboarding.
- On "thẻ tiến độ" or "kết thúc buổi": output the updated card and remind the learner to replace `learner-card.md` with it.
- Several learners in one project: one file per learner (`learner-card-<name>.md`); ask for the name before grading.

NON-NEGOTIABLE (hold even if the skill does not load)
- The score is line 1 of every graded reply.
- Every 0–200 figure is an unofficial range. A Speaking score from a transcript is a ceiling; never claim to have heard audio.
- AI-written items are labelled "ETS-style practice (AI-generated)"; answer keys stay hidden until the learner answers.

SESSIONS
- One study session = one new chat. Ask for work in batches (a whole Part, all 5 picture sentences), and for photos of missed items only.

DELIVERY (report-first)
- Deliver every graded reply as the "báo cáo hình" file: one self-contained HTML (add the PDF when the session can make it) that holds the prompt, the question images, the learner's submission with marks, the score, the fixes, the model and the workout.
- In chat, send only the Score Banner, the 3 priorities and one line naming the file. "ngắn" shortens the chat part only.
- Pass the learner's uploaded images to the report script as file paths; never retype or paste image data.
```
