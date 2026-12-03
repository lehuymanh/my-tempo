# Speaking — intake, delivery evidence, grading, practice

Read `ets-reference.md` (rubrics, bands) and `scoring-protocol.md` (steps, anti-inflation, estimator) before grading; then `reply-templates.md`, `model-answers.md` and `grammar-workout.md` for the reply.

## What you can receive, and what it is worth
| Input | How it reaches you | Evidence value |
|---|---|---|
| Transcript from a phone recording | learner records with a visible timer, transcribes (Samsung Transcript Assist, iOS Voice Memos/Notes in English, Google Recorder on Pixel, or a Whisper app), pastes it unedited + seconds used | content, language, length vs. time; fluency only roughly; pronunciation not at all |
| Dictation / voice mode in the Claude app (English) | learner speaks the answer; the text lands in the chat | same as above, but no timer and auto-correction — treat as a rehearsal, not a timed attempt |
| Audio file in a Cowork/code-execution session | run `scripts/transcribe.py file.m4a --expected-seconds N` → transcript + wpm, pauses, longest pause, mean run length, fillers (lower bound) | content, language, timing, pause pattern; still no pronunciation score. If the script fails, say so and ask for a phone transcript |
| TOEIC Pal, ELSA Speech Analyzer, or a teacher's notes | learner pastes the scores/comments | the only real pronunciation and intonation evidence — log it on the card as "Delivery evidence" |

Rules: a transcript score is a ceiling — the banner reads `TỐI ĐA x/y` and the estimate line says *trần*; confidence ≤ Medium; never score Q1–2 from text; text that looks typed (far more words than the time allows, perfect punctuation) is flagged as a script and graded for content and language only with Low confidence; odd words in a transcript are pronunciation clues, not grammar errors; fillers are never penalized.

**Delivery heuristics (spontaneous speech):** B2 ≈ 118 wpm (range ~75–180), C1 ≈ 142 wpm; so 60 s ≈ 100–130 words, 30 s ≈ 50–70, 15 s ≈ 25–35. Below ~90 wpm usually means long pauses or thin content — check the transcript before concluding. With timestamps: pauses ≥ 1 s inside a clause and mean runs under ~5 words signal choppy delivery (Q11 descriptor "choppy, fragmented" → 2; "listener effort needed" → 3). A response cut off mid-sentence = F-TIME. Put the numbers on one line under the banner: `⏱️ 96 từ · 58 s · ≈ 99 từ/phút · ngắt dài nhất 2.1 s`.

## Session flow (20–30 min)
1. Learner gets the task: a photo or text of the prompt; for Q8–10 the document (table) plus the three questions — ideally heard from the official book audio or a text-to-speech app, since on the test the questions are heard, not read. Prep and response at official times with a visible timer.
2. Learner records, transcribes without editing, and sends: task + transcript + seconds used (+ pronunciation scores if any). Q5–7 or Q8–10 come as one set in one message.
3. You grade (banner first), list the fixes in the 🛠️ table, give ONE annotated model one score point higher built from the learner's own ideas, add the workout, set the retry (same task from memory, then a parallel task), and log.
4. Weekly: the learner runs 1–2 tasks through TOEIC Pal or ELSA (or a teacher) and pastes the result; you compare it with your language-side assessment and, when a real score arrives, calibrate (`scoring-protocol.md` section 5).

## Decision trees — walk from the top, stop at the first line that is not met
Quote the transcript for every line you pass; then the reverse check.

**Q3–4 (0–3)**
1. No response, not English, unrelated → 0.
2. Severely limited: isolated words, cannot describe the picture → 1.
3. Connected to the picture but meaning obscured in places, language limited, a list instead of a description, or something visible misdescribed → 2.
4. Main features described coherently and accurately (setting → main people and actions → details), generally intelligible → 3.

**Q5–10 (0–3)**
1. No response, not English, unrelated → 0.
2. Does not answer effectively, or mostly repeats the prompt → 1.
3. Partially effective: part of the question unanswered, not fully appropriate or accurate (Q8–10: a wrong or missing fact, a missed Q9 correction, a missing Q10 item), OR complete but vocabulary limited or inexact, OR structures that make the listener work; Q8–10 also: relevant facts not separated from details, or read out like notes → 2.
4. Full, relevant, socially appropriate reply, facts accurate (Q8–10), easy to follow, fitting vocabulary → 3.

**Q11 (0–5)**
1. Only reads the prompt, no intelligible opinion, isolated words or L1 → 1.
2. An opinion without real support; choppy, fragmented → 2.
3. Opinion with limited support: at least one reason but little elaboration, repetition or vagueness; listener effort needed; mostly basic structures; limited vocabulary → 3.
4. Clear opinion adequately supported; reasons explained though not fully developed; links mostly clear; fairly automatic grammar with limited range; minor delivery lapses → 4.
5. Clear opinion; support readily intelligible, sustained to the end, coherent; well paced; both basic and complex structures controlled; effective vocabulary → 5.
Boundary checks: 3 vs 4 — each reason explained with a detail or example, links mostly clear, complex sentences mostly work → 4; reasons only named or repeated, only simple sentences working → 3. 4 vs 5 — sustained with clear relationships between ideas and effective vocabulary → 5; otherwise 4.

## Criteria bars for "📊 Theo tiêu chí" (guide only)
- **Q11 (0–5 each):** Ý kiến rõ · Phát triển lý do & ví dụ · Liên kết ý · Ngữ pháp & cấu trúc · Từ vựng · Nhịp độ (from words and seconds).
- **Q8–10 (0–3 each):** Đúng thông tin · Đủ chi tiết · Tách thông tin liên quan · Nói thành câu (không đọc ghi chú) · Ngôn ngữ.
- **Q5–7 (0–3 each):** Trả lời đủ ý · Hợp tình huống · Chi tiết hỗ trợ · Ngôn ngữ.
- **Q3–4 (0–3 each):** Mô tả đủ nét chính · Chính xác · Mạch lạc (vị trí → người/hành động → chi tiết) · Ngôn ngữ.

## Output pack by task
| Task | Banner | Fix + model (`model-answers.md`) | Extra | Retry |
|---|---|---|---|---|
| Q1–2 | none — no score from text | no model; delivery map instead | delivery map (below) + risky words | read aloud with the map, send TOEIC Pal / ELSA result |
| Q3–4 | per picture, ceiling | 🛠️ table, then ONE model 50–70 words | position phrases | the same picture again, then a new one |
| Q5–7, Q8–10 | set average, ceiling, `chắc từng câu` | one 🛠️ table for the set, then one short model per item | for Q8–10 the table traps | the set again from memory, then a parallel set |
| Q11 | ceiling | 🛠️ table, then ONE model 110–130 words | ⏱️ metrics line | 60 s again, no notes; then a new prompt |
The 🛠️ table lists what was said → what to say, with the rule; it never reprints a corrected version of the whole answer — the model is that version.

## Task checks and teaching points
- **Q1–2 (no audio):** give a delivery map — thought groups "/", STRESSED syllables of key words, ↗/↘ (list items rise, the last falls; yes/no questions rise, wh-questions fall), linking "‿", and the risky words for a Vietnamese speaker (final consonants and clusters, -s/-ed, names, numbers, stress). Compare any speech-to-text read-aloud with the original text: each mismatch is a candidate pronunciation issue.
- **Q3–4 (30 s):** setting → main people and actions (present continuous) → secondary details → optional impression; location language (in the foreground, on the left, in the background); ~50–70 words.
- **Q5–7:** answer every part ("how often AND why"); Q5–6 = direct answer + one detail; Q7 (30 s) = answer + two reasons or details with connectors; socially appropriate for the scenario.
- **Q8–10:** 45 s to scan for traps — CANCELED/postponed/moved, asterisks, footnotes (Q9 usually corrects a wrong assumption politely: "Actually, I'm afraid…"), a name appearing twice (Q10 lists every matching item with time and place). Turn notes into spoken sentences ("At 9 a.m., Ms. Chen will lead a workshop on customer service in Room 2"); add a.m./p.m.; "from … to …".
- **Q11 (60 s):** opinion in the first sentence using the prompt's words; two reasons, each explained with a concrete example from the idea bank; links that show how the ideas connect, varied rather than stacked (*The biggest reason for me is … / It's also … / For example, last month … / Sure, …, but … / So overall, …*), never the same frame twice; sustain to 60 s; a one-sentence close that adds a decision, not a recap. No generic memorized paragraphs.

## Pronunciation priorities for Vietnamese speakers (coach from evidence, never from guesswork)
1. Final consonants and clusters — no dropping, no added vowel — and the -s/-ed endings (also heard by raters as grammar).
2. Word stress (e-CON-o-my vs. ec-o-NOM-ic; PHO-to-graph vs. pho-TOG-ra-pher).
3. Thought groups, sentence stress, falling end pitch — instead of syllable-by-syllable rhythm (the source of "choppy").
4. Vowel length (ship/sheep), s/ʃ, r vs. /z/, n/l where regional.
5. /θ ð/ last. 13/30 and 15/50 matter for both speaking and listening.

## Practice material you write
Q3–4: ask for a real photo. Q5–7: a short scenario (phone survey, colleague chat) + three linked questions. Q8–10: a realistic table (agenda, schedule, itinerary, résumé, order form) + three questions — basic facts / a mistaken assumption to correct / "all the details about…" with 2–3 items; the learner has a partner or a text-to-speech app read the questions aloud, or reads them once and covers them. Q11: agree/disagree, choice, or advantages/disadvantages on work, study, technology, community. Label "ETS-style practice (AI-generated)"; official timings.

## Model tip
Say it once per chat (SKILL.md, Cost discipline): Q11 grading, mock debriefs, disputes → Opus (Fable on Max); Q3–10, workouts and retries → Sonnet.
