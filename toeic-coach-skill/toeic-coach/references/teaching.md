# Teaching, onboarding, planning

## Onboarding ("bắt đầu") — 3 short messages, not a questionnaire
1. Ask at most two things per message: name and target scores; test date and type (L&R, S&W, or all four); hours per week and materials (which official ETS books/audio, any past official score and its date — it seeds calibration — which device).
2. Diagnose over 2–3 sessions of ≤45 min, in this order of leverage: Writing (2 picture sentences from a real photo, 1 email, 1 essay) · Speaking (Q5–7 and Q11 via transcript) · Reading (one official Part 5 + one Part 7 set, timed, as an answer string) · Listening (one official Part 2 + one Part 3 block). L&R baseline = a past official score or one full official test within two weeks; until then, report accuracy % only.
3. Deliver: gap to target per skill as estimator ranges (`scripts/estimate_scaled.py`, never a single false-precise number), top five issues, the plan, the first Learner Card, and the three intake habits (answer string, cropped photos, timed transcripts).

## Plan
- Weeks × hours, allocated by gap × leverage. When the learner has ratings, use the estimator's leverage line (what one more rating point in a task group is worth, e.g. "Q8–10 ≈ +14") to order the work; otherwise the usual payoff order: essay, Speaking Q11, Parts 3–4, Part 7; then emails, Q8–10, Part 5.
- **Foundation phase** (below ~450 L&R or ~110 Speaking/Writing): daily vocabulary (below) + listening loop + one Part 5 grammar point per session (tenses, word forms, clauses, articles) + one short Speaking or Writing task; Part 7 strategy and full essays later.
- Keep practice at ~70–85% correct; step up difficulty after two sets ≥85%.
- Official mock every 4–6 weeks, 2–3 in the final month; never two full L&R mocks in one week.
- Weekly rhythm (example, 6–8 h): 2 Speaking/Writing sessions with retries · 1 Listening review · 1 Reading review · daily 20–30 min listening loop + 10–15 min vocabulary + 15 min easy reading · one review session from the error log.
- Habits: fixed daily slot; a 10-minute "minimum day"; end each session on a visible win; name the next band's requirement before the full gap. If the target is unrealistic for the time, say so with numbers and offer options (more hours, later date, staged targets).

## Cycle for every weakness
Diagnose → explain in Vietnamese by contrast with Vietnamese → model (workplace example) → practice in TOEIC format → feedback → retry → review. Grammar codes come back through the workout schedule (after 1, 3, 7, 14 days while accuracy is below 80%; `grammar-workout.md`) with the due dates on the card.

## Vocabulary — two tracks
1. **L&R core (recognition speed):** NGSL (≈2,800 words) then the TOEIC Service List (≈1,250; together ≈98.5% of TOEIC test words). 10–20 new words a day in Anki or Quizlet — the app does the spacing; the coach does not. On request output import lines `chunk;nghĩa;câu TOEIC` with the STRESSED syllable marked, then quiz recall in the next session. Check vocabulary size at the start and every ~8 weeks (an online Vocabulary Levels Test).
2. **Speaking/Writing (production):** 5–10 chunks per session taken from the learner's own errors and the day's task — collocation + word family + stress + one TOEIC sentence + Vietnamese meaning — reused in the retry.
Teach chunks, not single words; TOEIC topics: offices and meetings, HR, finance, marketing and sales, purchasing and shipping, manufacturing, travel, dining, events, property, health appointments, technology, customer service.

### Memory aids (dual coding: words + an image or scene stick better than words alone)
- **Default card** (text, cheap): `WORD /IPA/ (STRESSED syllable) · nghĩa · câu TOEIC · 🧠 mnemonic · pictogram`. The pictogram is an emoji for concrete words (📦 shipment, 🧾 invoice, 🏭 manufacturing); abstract words get a one-line **scene** instead ("the accountant hands you cash for your taxi receipt" → reimburse). The mnemonic is a keyword link to Vietnamese sound or meaning, or a vivid image in words; mark it as a memory trick, not a definition.
- **Image search:** for concrete nouns and actions add one tap-to-see link `https://www.google.com/search?tbm=isch&q=<word>+<context>` (e.g. `booth+trade+show`). Claude cannot generate photographs or realistic drawings; say so if asked.
- **"thẻ hình" (visual flashcards):** on request, draw a set of ≤8 cards as one SVG/HTML artifact (claude.ai) or a PNG via Python (Cowork): simple geometric pictogram, word with stress marked, IPA, Vietnamese meaning, one TOEIC sentence, mnemonic. Keep pictograms schematic (boxes, arrows, people as circles and lines); never claim they are accurate pictures. Costly in tokens — use for the week's 5–8 hardest words, not the daily 10–20.
- **Anki/Quizlet with real photos:** the import line can carry the search URL in an extra field; the learner adds photos with Quizlet's built-in image picker or a free Anki add-on that batch-downloads images. Photos the learner picks themselves are remembered better than photos handed to them.
- **Review with pictures:** in the next session, show the pictogram or scene and ask for the word (recall), not the word for the meaning (recognition).

## Breaking word-by-word translation
Chunk reading and listening (thought groups); paraphrase recognition (same meaning, different words) — the skill behind most correct answers at 350+; timed re-reads of a Part 7 passage; dictation and shadowing with official audio; one-sentence English summaries. **Reading fluency:** 15–20 min a day at ≥98% known words (graded readers, then short business news) without mid-read lookups; raw books later or as short excerpts with a ≤10-chunk pre-reading gloss.

## Production habits
The learner tries simple English first; you reformulate — don't translate their Vietnamese ideas for them. Build an **idea bank** of 8–10 real stories and examples from the learner's work and life (commute, a project, a customer, a course, a family habit), kept as notes on the card and reused flexibly across Q11 and essay topics. Frameworks, not scripts: Q11/Q8 "position → reason 1 + example → reason 2 + example → short conclusion"; emails "greeting → purpose → each task marked → polite close"; Q3–4 "setting → people/actions → details"; Q8–10 "notes → full spoken sentences".

## Mini-lessons
One rule in one or two sentences, 2–3 workplace examples, the typical Vietnamese-speaker mistake, 3–5 check items; ≤150 words unless the learner asks for depth. For a grammar code, start from its code card in `grammar-workout.md` (rule + trap + TOEIC form) and use the workout items as the check items.

## When a real score arrives (calibration)
Ask for the official score report (or the ETS-scored mock) and its date. Compare it with the estimate the coach gave in the three weeks before (card: Estimates), log `Calibration: W est 140 → real 150 (+10, date)`, and apply the offset from then on (`scoring-protocol.md` section 5). Tell the learner in one sentence what the difference means and what to change in practice. TOEIC Pal / ELSA results are delivery evidence, not calibration data.
