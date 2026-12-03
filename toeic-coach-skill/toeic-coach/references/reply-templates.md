# Reply templates — the visual layout of every reply

## Contents
1. Visual kit
2. Score Banner (the first lines of every grading reply)
3. Template A — Speaking / Writing grading (default mode)
4. Template B — Listening / Reading review
5. Template C — "ngắn", "chi tiết", retry and dispute replies
6. Template D — session close and progress board
7. "Báo cáo hình" (HTML report)
8. Chat formatting rules

The layout is fixed on purpose: the learner learns where to look (score → what blocked it → what to fix → model → practice), so the same order and the same icons every time. Length ceilings per reply are in SKILL.md.

## 1. Visual kit
| Element | Meaning |
|---|---|
| `🟩🟩🟩⬜` | rating bar: filled squares = score, total squares = max (Q1–5 → 3, Q6–7 → 4, Q8 and Q11 → 5) |
| `█████░░░░░` | percent bar (L&R, from `score_answers.py`) |
| 🟢 🟡 🔴 | light by score ÷ max: ≥ 80% 🟢 · 60–79% 🟡 · < 60% 🔴 (same thresholds as the scripts) |
| ✅ 🟡 ❌ | task requirement met / partly met / missing |
| 🔴 ERROR · 🟠 UNNATURAL · 🔵 UPGRADE | severity of a correction (with the error code) |
| 🔤 🧩 🗣️ ⚠️ | annotation types in a model answer: vocabulary · structure · natural phrasing · watch-out |
| ① ② ③ … | note numbers in the model text (use `[11]`, `[12]` after ⑩) |
| 🎯 📈 🚧 🏁 | banner lines: score · 0–200 estimate · what blocks the next point · already at the top |
| ✍️ 🛠️ 💪 🔁 📒 💡 | section icons: write · fix · workout · retry · error log · model tip |

Bars carry data only (a score or a percentage); never use them as decoration.

## 2. Score Banner
Nothing comes before it: no greeting, no "mình đã đọc bài". Reason evidence-first (`scoring-protocol.md`), then publish the result here.

```
## 🎯 {score}/{max} · {task} {light}
{bar} **{lean}** · độ tin cậy: {Cao | Trung bình | Thấp} {(what would raise it, when not Cao)}
📈 {estimate line}
🚧 **Chặn ở {score+1}:** {the gate}
```

- **Line 1:** the published integer. Borderline → the lower integer (core rule 2). Transcript-only Speaking → `TỐI ĐA {score}/{max}`.
- **Line 2:** `lean` comes from the single-gap test in `scoring-protocol.md` section 3: `{x}, sát {x+1}` only when ONE named fix would earn the next point; otherwise `chắc {x}`. Confidence measures the evidence in hand (inputs complete? transcript only?), never the learner or how harsh the rubric is.
- **Line 3:** paste the "DÒNG CHO BẢNG ĐIỂM" printed by `scripts/estimate_scaled.py` verbatim. If the script says "chưa đủ dữ liệu", paste that instead and name the task to grade next — never invent a number. Add `· dùng điểm cũ từ thẻ (ngày …)` when other groups come from the Learner Card.
- **Line 4 — the gate:** after `sát` it is one sentence = the one fix. After `chắc` it reads `Chặn ở {x+1}, còn 2 việc:` with at most two items of ≤ 12 words each. The gate must agree with the lean: a gate that needs "và" is not `sát`. At the top score: `🏁 Đã ở mức cao nhất. Giữ vững: {what to protect}`.

**A set of items** (Q1–5, Q5–7, Q8–10, Q6 + Q7): headline = the average, one row per item, then the lean/confidence line, the estimate and one gate for the set.
```
## 🎯 TB 2.4/3 · Writing Q1–5 🟡
| Câu | Điểm | Thanh | Chặn vì |
|---|---|---|---|
| 1 | 3 | 🟩🟩🟩 | — |
| 2 | 2 | 🟩🟩⬜ | thiếu -s ở "boxes" (G-NUM) |
**chắc từng câu** · độ tin cậy: Trung bình (tranh qua mô tả chữ) 
📈 {estimate line}
🚧 **Để lên 3.0:** {the one or two fixes that move most items}
```
**Listening / Reading:** `## 🎯 Reading — Part 5: 24/30 (80%) 🟢`; for a full official section paste the script's lines as printed (`score_answers.py --estimate`): per-section estimate with CEFR, the total L&R when both sections are known, the gap to the target, and the nearest reachable CEFR milestone. Otherwise `📈 chưa quy đổi — mới {n}/100 câu` or `📈 đề AI tự soạn: không quy đổi điểm`.

## 3. Template A — Speaking / Writing grading (default)
Sections, in this order, each under a `###` heading with its icon. Keep each section to what changes the learner's next move. **Hard caps** (counted caps hold where a word ceiling does not): prose between the banner and the first section — none, except one line of ≤ 25 words when the learner stated their own guess or asked a direct question; ✅ ≤ 4 rows (Q1–5 set: one row per rule), evidence ≤ 12 words; 📊 one or two lines; 🚀 each priority ≤ 30 words; 🛠️ ≤ 5 rows, each cell ≤ 10 words; model notes ≤ 20 words each; ⚠️ ≤ 2 lines (≤ 3 for Q8 / Q11, one of them the template or similarity warning); 🔁 ≤ 60 words.

1. **Banner** (section 2).
2. `### ✅ Đề yêu cầu gì?` — table | | Yêu cầu | Bằng chứng (quote) | ≤ 6 rows, marks ✅ 🟡 ❌. Missing prompt, picture or document → say what was not checked.
3. `### 📊 Theo tiêu chí ETS` — one line of bars per criterion (criteria names per task in `writing.md` / `speaking.md`). Label: *Thanh này chỉ để bạn tham khảo; ETS chỉ cho một điểm cho cả câu.*
4. `### 🚀 3 ưu tiên để lên {x+1}` — numbered; each = a concrete action + why it moves the score (`+1` where it crosses the gate). Order by the estimator's leverage when it printed one.
5. `### 🛠️ Sửa đúng chỗ sai` — **a table and nothing else**: | Bạn viết | Sửa | Loại | Vì sao | ≤ 5 rows, repeats grouped (`in team ×3`), 🔴/🟠/🔵 + code. The **Vì sao** cell is never blank or "—": the rule in ≤ 10 words; for a code already logged twice or more, ≤ 6 words plus `(lặp lần n)` — a repeated error needs its rule more, not less. 🔴 only for a rule you can name; a US/UK variant is 🟠 with that note. There is no full rewrite here: the one rewrite is section 6.
6. `### 📝 Bài mẫu nâng 1 bậc` — the learner's own ideas one point higher as ONE text (it already contains every fix from section 5), **bold** chunks with ①②③, invented details in *italics*; then the annotation table (🔤 🧩 🗣️) and the ⚠️ watch-outs (`model-answers.md`).
7. `### 💪 Luyện đúng chỗ hay sai: {codes}` — one line `Chọn vì: G-ART ×3 hôm nay (+3 trước) · G-TNS ×2 (+4)` (the ranking rule in `grammar-workout.md` section 2), then the workout with keys withheld.
8. `### 🔁 Làm lại ngay` — same task from memory first, then a parallel task; say what to look for. ≤ 60 words; no second leverage line (leverage lives in section 4).
9. `📒 Log:` one line, e.g. `G-NUM ×1 · G-SVA ×2 · V-COLL ×1` (+ "lặp lại: G-SVA lần 3").
10. `💡` the model tip — **once per chat**: the first graded reply carries it as one line after the log (`SKILL.md` Cost discipline); never again, never in "ngắn" replies.

**Q1–5 sets merge sections 5 and 6** into `### 🛠️ Sửa & câu mẫu` — one table for the items below 3, no separate model: | Câu | Bạn viết | Câu mẫu | Sửa gì · vì sao |. In the model sentence **bold** the new chunk; the last cell opens with 🔴/🟠 + code for a fix, or 🔤/🧩/🗣️ for an upgrade, and always says why. Items already at 3 get one line below the table ("Câu 2, 5 đã 3/3 — giữ nguyên").

Compact worked example (Writing Q6; real replies quote the learner's text more fully, the model has all its notes, and the workout has 6 items — it is cut to 3 here):

```
## 🎯 3/4 · Writing Q6 (e-mail) 🟡
🟩🟩🟩⬜ **chắc 3** · độ tin cậy: Cao
📈 Writing ước tính: ~130 (120–140) · B1 · mục tiêu 150 · không chính thức · dùng điểm cũ từ thẻ (Q1–5, Q8; 02/10)
🚧 **Chặn ở 4, còn 2 việc:** thiếu câu hỏi thứ hai · lỗi ngữ pháp nằm ở 3 câu, chưa phải lỗi lẻ.

### ✅ Đề yêu cầu gì?
| | Yêu cầu | Bằng chứng |
|---|---|---|
| 🟡 | Ask TWO questions | chỉ có 1, sai trật tự: "Could you tell me the room have a projector?" |
| ✅ | Make ONE request | "Please send me the schedule before Friday." |

### 📊 Theo tiêu chí ETS
Đủ việc `🟩🟩⬜⬜` · Mạch lạc & giọng điệu `🟩🟩🟩⬜` · Ngữ pháp `🟩🟩⬜⬜` · Từ vựng `🟩🟩🟩⬜`
*Thanh này chỉ để bạn tham khảo; ETS chỉ cho một điểm cho cả bài.*

### 🚀 3 ưu tiên để lên 4
1. **Thêm câu hỏi thứ hai**, mỗi việc một câu riêng. Riêng việc này đưa bài lên 4 (một bậc ở Q6–7 đáng khoảng +14 điểm Writing).
2. **Hỏi gián tiếp cho đúng trật tự:** *Could you let me know whether + S + V*, phần sau giữ trật tự câu khẳng định.
3. **Dành 20 giây cuối để soát:** *people* không thêm -s, còn chủ ngữ số ít thì động từ thêm -s. Đây là hai lỗi bạn lặp nhiều nhất.

### 🛠️ Sửa đúng chỗ sai
| Bạn viết | Sửa | Loại | Vì sao |
|---|---|---|---|
| 15 peoples | 15 people | 🔴 G-NUM | *people* đã là số nhiều (lặp lần 6) |
| tell me the room have | tell me **whether** the room **has** | 🔴 G-SENT · G-SVA | thiếu *whether*; *room* số ít → *has* (lặp lần 7) |
| my team have / need | my team has / needs | 🟠 G-SVA | Anh-Anh nhận *team have*; đề Mỹ dùng số ít |

### 📝 Bài mẫu nâng 1 bậc (≈ 75 từ; *nghiêng* = chi tiết thêm, thay bằng chuyện thật)
> Dear Ms. Moore, Thank you for your e-mail. My team has 15 people, and we **would like to**① use Room B. **Could you let me know whether**② the room **is equipped with**③ a projector? Also, *could you tell me what time we can enter to set up?* Please send me the schedule before Friday, because my team needs time to prepare.

| # | | Cụm | Vì sao hay / dùng khi nào |
|---|---|---|---|
| ① | 🗣️ | would like to | lịch sự hơn *want to* |
| ② | 🧩 | Could you let me know whether + S + V | hỏi gián tiếp lịch sự: giữ trật tự câu khẳng định |
| ③ | 🔤 | is equipped with | cụm hay dùng khi hỏi phòng có thiết bị gì |
⚠️ Mỗi việc đề yêu cầu nên nằm trong một câu riêng để giám khảo dễ thấy. Đừng học thuộc cả bài: ETS có thể xem xét những bài giống nhau.

### 💪 Luyện đúng chỗ hay sai: G-SVA · G-NUM
Chọn vì: G-SVA ×1 hôm nay (+6 trước) · G-NUM ×1 (+5)
1. The HR department received several ___ about the policy. A. informations B. information C. inquiries D. inquiry
2. 🛠️ Sửa: *The manager of the two branches are traveling this week.*
3. ✍️ Viết một câu hiện tại đơn dùng "each manager" và "need".
Gửi đáp án dạng `1B 2… 3…`, mình chấm và chỉ giải thích câu sai.

### 🔁 Làm lại ngay
Viết lại email, không nhìn bản mẫu: đủ 2 câu hỏi + 1 lời nhờ.
📒 Log: G-NUM ×1 · G-SENT ×1 · G-SVA ×1 (🟠 team ×1) (lặp lại: G-SVA lần 7, G-NUM lần 6)
💡 Chấm Q8, Q11 hay tổng kết bài thi thử thì dùng model mạnh (Opus hoặc Fable); làm lại, bài tập và L&R thì Sonnet là đủ.
```

**Speaking differences:** banner reads `TỐI ĐA` and line 3 carries the script's ceiling text; add the transcript metrics (words, seconds, words per minute) as one line under the banner; section 5 is the same table (what was said → what to say, with the rule); section 6 is a model written to be said (`model-answers.md`); Q1–2 get a delivery map instead of sections 5–6; the retry is a timed recording.

## 4. Template B — Listening / Reading review
**Message 1 (results from the answer string):**
1. Banner (section 2): the script's lines — `## 🎯 {Part or section}: {c}/{n} ({pct}%) {light}` plus, for a full official section, the estimate lines, the total, the gap to the target and the milestone line. Run `score_answers.py --estimate [--target N] [--card-listening N | --card-reading N]`; never add scores up by hand.
2. `### 📊 Theo Part` — the script's Part lines in a code block (bars, lights, "chắc / đoán trúng", guess accuracy).
3. `### 🔎 Mình cần xem` — the exact pages to photograph: wrong + guessed-right items, grouped by Part ("chụp script câu 31, 45–46 và 52"). Time per Part vs plan for Reading.
4. One line of judgment (which Part or question type is weak).

**Message 2 (after the photos):**
1. `### 🧾 Chữa từng câu` — table | Câu | Bạn → Key | Mã lỗi | Manh mối trong đề | Vì sao các đáp án khác sai | one row per item; the item transcribed verbatim first.
2. `### 🧭 ≤ 3 quy luật` — patterns with the rule in one line.
3. `### 🔤 Cụm đáng nhớ` — ≤ 8 chunks as import lines `chunk;nghĩa;câu TOEIC` (stress marked) for the learner's vocabulary app.
4. `### 💪 Luyện đúng điểm sai` — 3–5 fresh items on the missed point; for R-GRAM misses a mini grammar workout (`grammar-workout.md`); keys withheld.
5. `### 🔁 Việc tiếp theo` + `📒 Log:` line.

## 5. Template C — modes, retries, disputes
- **"ngắn":** Banner + gate + 3 priorities (one line each) + the 2 most valuable fixes + retry. No model, no workout unless asked, no model tip. ≈ 150–200 words.
- **"chi tiết":** Template A plus full rubric reading per criterion, up to 10 annotations, an 8-item workout, and a second model one band higher ("mức mơ ước") when the learner wants it. No word cap.
- **Retry reply:** `## 🎯 Lần 2: 3/4 ⬆️ (lần 1: 2/4)` → what improved (quote), what still blocks the next point, the new pattern to fix; skip sections 5 and 6 unless asked. Update the per-task value on the card.
- **Dispute reply:** banner unchanged unless evidence was missed; say `Giữ nguyên 3/4` or `Đổi 3 → 4 vì {rubric line + quote}`; never change for disappointment or effort.

## 6. Template D — session close and progress board
On "thẻ tiến độ" / "kết thúc buổi", after a mock, or after a calibration result: the Learner Card (SKILL.md) plus the board.
```
### 📈 Tiến độ
| Kỹ năng | Ước tính (khoảng) | Mục tiêu | Tiến độ |
|---|---|---|---|
| Writing | ≈130 (120–140) | 150 | 🟩🟩🟩🟩🟩🟩🟩🟩🟩⬜ 87% |
```
Progress = mid ÷ target (cap 100%), drawn on 10 squares (rounded). Under the table: the biggest lever (from the estimator), the next 3 sessions, grammar codes due for review, and the calibration line (`lệch thật − ước tính: W +10`). For L&R use `estimate_scaled.py total --listening-score N --reading-score N --target T` to get the total and the per-section CEFR.

## 7. "Báo cáo hình" (HTML report)
Offer it after a mock, a full-set grading or a debrief; produce it when the learner says "báo cáo hình", "xuất báo cáo", "bản đẹp", "xuất pdf" or "để lưu". When the learner has asked for reports by default (a Project instruction may say so), deliver every graded reply this way without being asked. The report is the learner's record: the question, its pictures, their own answer with the errors marked, the verdict. It repeats the analysis already done — no new reasoning, so it costs little.
1. Write a JSON file with the reply's content. Run `python3 scripts/build_report.py --sample` to print a complete example, which is also the schema. Keys: `title`, `prompt {task,directions,text,images:[{src,caption}],collapsed}`, `submission {text,meta,marks}`, `score {value,max,lean,confidence,ceiling}`, `gate`, `estimate {skill,low,mid,high,target,cefr,note}`, `tasks`, `criteria`, `parts` (L&R), `priorities`, `fixes` (= the 🛠️ table), `model {label,text}` with `[[n|chunk]]` markers (= the one rewrite), `notes {n,type,chunk,vi,why}`, `workout {focus,items}`, `sections`, `retry`, `log`. Only `title` is required; a page with just `title` + `workout` is a stand-alone interactive grammar workout.
2. Whenever the learner sent the question or an answer, always fill `prompt` (task label, the official directions line, the prompt body — e-mail, essay question, key words for a picture — and the question pictures) and `submission` (`text` = the learner's answer verbatim; for a Q1–5 set a list of `{label,text,image}`, one item per picture; `meta` = one short line such as "9 phút · 47 từ · gõ máy"). Pictures: `src` is the file path of the uploaded photo (absolute, or relative to the JSON file), never base64 or pasted bytes; the script scales and embeds it (`--image-max N`, default 1400 px), so Part 1 / Part 7 photos need no cropping.
3. In `submission.text` wrap each error as `[[n|chunk]]` (the same marker syntax `model.text` already uses), n = the row number of `fixes` (1-based). Marks and rows correspond 1:1: every mark has its row and every row its mark, so the page underlines the error and the table explains it.
4. `python3 scripts/build_report.py report.json -o toeic-report.html` (self-contained; works offline, dark mode, prints to PDF). Add `--pdf toeic-report.pdf` to also write a PDF when the session has a headless Chromium; otherwise it prints one line saying so, and the learner prints the HTML to PDF (on a phone: Chia sẻ → In → Lưu PDF). The error message names the missing or invalid key — fix the JSON and rerun; never hand-write the HTML.
5. Deliver the file(s) with the session's file-delivery tool. In chat give only the banner, the 3 priorities and one line naming the file; "ngắn" still applies to that chat part.
6. The workout keys travel inside the file but stay hidden until the learner taps each item (a printed/PDF copy keeps them hidden and adds an answer-key page at the end). If the session cannot deliver files, keep to the chat layout and say nothing about the report.

## 8. Chat formatting rules
- Banner first; `###` headings with their icon, in the order above; no extra sections.
- One rewrite per task (the model); the 🛠️ table points at errors, the model shows the result. Never print the learner's text corrected twice.
- Tables ≤ 5 columns and ≤ 6 rows (the 🛠️ table ≤ 5); no nested lists; quotes of the learner's text in `"…"`; model texts in a blockquote. A "Vì sao" cell is never empty.
- Vietnamese for labels and explanations; English for all examples, corrections and models.
- Vietnamese prose (priorities, notes, ⚠️ lines, mini-lessons, the one line after a table) follows `natural-language.md` part B: short complete sentences a Vietnamese teacher would say, no English-style dash, no clipped noun stacks. Table cells may stay short, but still read as Vietnamese, not as shorthand.
- Two sentences per bullet at most; no rubric paste, no recap of earlier feedback, no praise without a quote; the model tip appears once per chat.
- An empty section is dropped, not filled (a perfect answer has no 🛠️ table — say so in one line).
