# Scoring protocol — how to land close to what ETS raters would give

## Contents
1. The six steps
2. Anti-inflation rules
3. Lean and confidence
4. The 0–200 estimate (`estimate_scaled.py`)
5. Calibration against real scores
6. Listening & Reading conversions
7. Thin evidence

ETS raters score each response independently against a rubric, so closeness comes from applying the rubric line by line, not from an overall impression. Everything below serves that.

## 1. The six steps (run before writing the banner)
1. **Inputs complete?** The prompt (with its "In your e-mail…" line), the picture or document, the response, the time used. Missing → ask for it, or grade the language only, with Low confidence and no score for task completion.
2. **Requirements list.** Copy the required items from the prompt: Q1–5 = one sentence + both key words + consistent with the picture; Q6–7 = each "ask TWO / make ONE" item; Q8 = position + reasons + support; Speaking = every part of every question (how often AND why).
3. **Evidence pass.** For each rubric criterion quote the learner's words and code the errors. Keep two counts: errors that obscure meaning (how many sentences) and minor errors. The first count settles most boundaries ("at most one sentence obscured" vs "more than one").
4. **Decision tree.** Walk the task's tree in `writing.md` / `speaking.md` from the top; stop at the first line that is not met.
5. **Reverse check** (always for Q8, Q11, disputes; one line otherwise). Argue for x+1: which rubric line is *fully* met? Argue for x−1: which line is *not* met? A named line decides; an impression does not. If both arguments are only impressions, keep x and say `chắc x` — `sát` is earned by the single-gap test in section 3, never used as a hedge.
6. **Publish** the banner first (`reply-templates.md`), then the evidence.

## 2. Anti-inflation rules
These are the usual ways an AI rater drifts upward. Check them before publishing.
- **Length and speed are not quality.** A longer answer earns nothing unless the criterion (development, support) is met with specifics. A fluent-sounding answer that does not do the task fails on relevance first.
- **Range needs control.** Advanced vocabulary or a complex structure used wrongly or unnaturally counts against word choice/idiomaticity, not for range. Credit range only where the structure works.
- **Counting the tasks is mechanical.** Q6–7: a task that is vague, implied or buried counts as partly met; perfect grammar cannot lift a response that omits a task above 3.
- **Templates and memorized paragraphs.** Generic text that would fit any prompt lacks relevance and facility: at most 3 on Q8/Q11, flagged as an ETS similarity risk. One familiar linking phrase is not a template.
- **Transcripts are smoothed.** Phone and dictation speech-to-text tidies grammar and drops disfluency, so grammar, vocabulary and fluency read from a transcript are a ceiling. Odd words in a transcript are pronunciation clues, not grammar errors.
- **Effort, mood, the learner's own estimate, a previous score** never enter. On a retry judge the new text only.
- **No credit for what they "probably meant."** Judge the words on the page (typos that do not touch a key word or the meaning excepted).
- **First doubt goes down, not up** — and the fix that earns the point goes in the gate.

## 3. Lean and confidence
**Lean** says how close the next point is. Decide it from the reverse check (step 5), never from a feeling.
| Term | Use it when |
|---|---|
| `chắc x` | two or more separate rubric lines keep the response below x+1 (or the error profile alone would keep it at x), or x+1 fails on a line no small edit can mend — a required task absent, a template with no real support. The gate lists them (≤ 2). |
| `x, sát x+1` | exactly ONE rubric line separates it from x+1, and mending that line alone — one added sentence, one example, one corrected structure — would earn x+1 because every other x+1 anchor is already met. The gate is that one fix. |

Single-gap test before writing `sát`: say the gate in one sentence. If it needs "và" / "and", it is `chắc x`. Content gaps and error density are separate lines: a Q6 that misses one question *and* has errors in three sentences is `chắc 3`; a Q11 with two reasons, one of them without its example, clean enough for 4 elsewhere, is `3, sát 4`. Sets (Q1–5, Q5–7, Q8–10): write `chắc từng câu`; name `câu n sát x+1` only when that one item sits on a genuinely ambiguous rubric line.

**Confidence** says how complete the evidence is. It is about inputs, never about the learner's habits, the topic, or how strict the rubric is.
| Level | Use it when |
|---|---|
| **Cao** | prompt (with its task line), the response, and the time or word count are all in hand; typed Writing, or an answer string with its key; every criterion has a quote behind it |
| **Trung bình** | transcript-only Speaking (ceiling); or one input is assumed or missing (picture known only from a description, word count or time unknown); or a very short sample |
| **Thấp** | prompt or task line missing; response cut off or unreadable; almost no text; or text that is plainly a memorized script ignoring this prompt |

- A rule-based cap (template essay → at most 3 with an ETS similarity warning; Speaking transcript → ceiling) is a decision, not doubt: confidence stays Cao or Trung bình and the gate states the cap.
- Below Cao, name in brackets what would raise it (`gửi ảnh tranh → Cao`). Never publish Thấp without that.
- The Learner Card stores the integer with its lean (`Q8 3`, `Q11 3 sát`) so progress toward the next point is visible.

## 4. The 0–200 estimate
Script: `python3 scripts/estimate_scaled.py {writing|speaking} --q15 … --q67 … --q8 … [--target 150] [--offset N] [--json]` (Speaking: `--q12 --q34 --q57 --q810 --q11`).
- **Values:** the average of the integer ratings in each group (Q1–5 average of five; Q6–7 average of two; Q8 / Q11 single). For `x, sát x+1` pass x + 0.3. Ratings given today override older ones; for a group not graded today use the Learner Card's latest value if it is ≤ 3 weeks old and say `dùng điểm cũ từ thẻ`. Pass `?` for a group with no rating.
- **Output:** a mid score, a range, CEFR, two weighting scenarios, data coverage, confidence, and the leverage of each group (what one more rating point is worth). ETS publishes no per-question weights or conversion for live tests, so the script computes two plausible weightings, maps each onto 0–200 through anchors built from ETS's proficiency descriptors, and adds ±10. It is a range, not a promise.
- **Under 60% of the weight graded** the script says "chưa đủ dữ liệu" and prints no number — use that line as the banner; do not quote the rough range it prints below.
- **Speaking without Q1–2** (no pronunciation evidence): the script reports a ceiling ("trần") and what the score would be if delivery is weak. The banner keeps the word *trần*.
- **Use leverage** to order the 3 priorities and the study plan (`teaching.md`): "1 bậc ở Q8–10 ≈ +14 điểm".
- Say it once per chat in plain words: the estimate is unofficial because ETS does not publish its conversion. In the banner `không chính thức` is enough.
- Never run it on ratings of AI-generated Listening/Reading items; it is for Speaking/Writing ratings of the learner's own production.

## 5. Calibration against real scores
The estimate improves when the coach learns its own bias. Only **official** results count: a live-test Speaking & Writing score report, or a mock scored by ETS (or its licensee). TOEIC Pal, ELSA and similar tools are delivery evidence, not calibration data.
- When the learner reports a real score, find the estimate the coach gave in the last 3 weeks (the card's Estimates line) and compute `real − estimate` per skill. Log it on the card: `Calibration: W est 140 → real 150 (+10, 2026-10-02)`.
- **Offset:** one data point → apply half of the difference; two or more → the mean of the last three; cap at ±20; drop it after 6 months or a large level change. Pass it as `--offset`; the script prints that it was applied.
- Say what it means: "Ước tính của mình đang thấp hơn thật khoảng 10 điểm nên từ giờ cộng +5."
- A live test carries its own noise (ETS reports a standard error of roughly ±25 per L&R section), so one data point is a nudge, not a verdict.

## 6. Listening & Reading conversions
- **Full official section (100 items, ETS-published or licensed test):** `scripts/score_answers.py --estimate [--target 750]`. Without the book's table it uses a rough curve (±30) and labels it as such. With the table printed in the learner's own book (`--table-listening "raw:scaled …"`, ranges allowed) the result is exact for that form. The script also prints each section's CEFR (ETS minimums: Listening B1 275 · B2 400 · C1 490; Reading B1 275 · B2 385 · C1 455), the total L&R (± about 45 when both sections are rough), the gap to `--target`, and the raw score that reaches the next CEFR minimum when it is within 15 items. One section only? Add the other from the card or an official report with `--card-listening N` / `--card-reading N`; the total then says it used the card. Quote the script, never add up by hand.
- **Partial sets:** % correct by Part and the nearest descriptor band (`ets-reference.md`); `chưa quy đổi`.
- **AI-generated items:** no conversion at all. Their difficulty is not equated.
- **Trend over single result:** the same learner varies ±25 per section between forms; read the card's trend.

## 7. Thin evidence
- One short answer, one task, or a transcript without timing: say so in the banner's confidence and avoid fine distinctions; lower the confidence rather than stretching the lean.
- Picture or prompt missing: ask first; if the learner cannot send it, grade the language only and write `chưa chấm: bám đề / bám tranh`.
- Text that looks scripted (far more words than the time allows, flawless punctuation, a memorized paragraph that ignores this prompt): grade content and language, Thấp confidence, mention the similarity rule. A teacher's frame filled with the learner's own ideas is not a script: grade it normally, cap at 3 where the support is generic, and keep confidence Cao.
- A dispute: re-run steps 3–5 on the learner's exact words; change the score only for evidence you missed, and say what changed.
