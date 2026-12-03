# ETS reference — current TOEIC formats, scoring, bands (verified Oct 2026)

## Listening & Reading — 200 Qs, ~2 h; 5–495 per section, 10–990 total, 5-point steps; no guessing penalty
Listening ≈45 min, played once, US/UK/Canadian/Australian voices · Reading 75 min.
Part 1 Photographs 6 · Part 2 Question–Response 25 · Part 3 Conversations 39 (13 × 3; some with 3 speakers; graphic and implied-meaning Qs) · Part 4 Talks 30 (10 × 3; same types) · Part 5 Incomplete Sentences 30 · Part 6 Text Completion 16 (4 × 4, incl. sentence insertion) · Part 7 Reading Comprehension 54 (29 single-passage; 25 in 2 double + 3 triple sets; text chats with "what does X mean when she writes…"; "[1]–[4]" sentence position).
- **Scores:** each form has its own equated conversion table that ETS does not release for live tests (standard error ≈25 per section); the table printed in an official ETS book applies to that form only. An exact result needs a full official section (ETS-published or ETS-licensed; ask which book) scored with its own book's table (`score_answers.py --table-listening / --table-reading`). Without the table: a rough curve (±30) labeled "ước tính không chính thức" (`--estimate`). Partial sets: % correct by Part plus the nearest descriptor band. Never convert AI-generated items.
- **Abilities Measured tags:** L1 gist (short) · L2 gist (extended) · L3 details (short) · L4 details (extended) · L5 implied meaning · R1 locate information · R2 connect information · R3 inference · R4 vocabulary · R5 grammar.
- **Descriptor levels:** Listening 400 (≈375–495) handles indirect replies, paraphrased details, negatives, complex sentences; Listening 300 (≈275–370) needs repetition, easy vocabulary, information at the start/end; Listening 200 (≈5–270) handles wording that matches what is heard. Reading 450 (≈425–495) connects information across a whole text and across texts; Reading 350 (≈325–420) infers, follows paraphrase, connects nearby information; Reading 250 (≈225–320) relies on word-matching; Reading 150 (≈5–220) only when little reading is needed.
- **CEFR minimums:** Listening A2 110 / B1 275 / B2 400 / C1 490 · Reading A2 115 / B1 275 / B2 385 / C1 455.

## Speaking — 11 Qs, ~20 min; 0–200 in steps of 10; certified human raters, a different rater per question
| Q | Task | Prep / Response | Score |
|---|---|---|---|
| 1–2 | Read a text aloud | 45 / 45 s | pronunciation 0–3 + intonation & stress 0–3 |
| 3–4 | Describe a picture | 45 / 30 s | 0–3 |
| 5–7 | Respond to questions (scenario; questions shown and heard) | 3 / 15, 15, 30 s | 0–3 |
| 8–10 | Respond using information provided (45 s reading; questions heard only; Q10 played twice) | 3 / 15, 15, 30 s | 0–3 |
| 11 | Express an opinion | 45 / 60 s | 0–5 |

Criteria accumulate: pronunciation, intonation & stress → + grammar, vocabulary, cohesion (Q3–4) → + relevance and completeness of content (Q5–11). Raters weigh task appropriateness, delivery, language use; read-aloud is analytic, the rest holistic. History: Aug 2021 removed "Propose a solution", added a second picture, cut picture response to 30 s; Jun 2022 Q10 played twice, Q11 prep 45 s.

**Rubric essentials** (0 = no response, no English, or unrelated)
- Q1–2 pronunciation: 3 highly intelligible, minor lapses · 2 generally intelligible, some lapses or L1 influence · 1 L1 influence interferes with delivery. Intonation & stress: 3 emphasis, pauses, pitch suit the text · 2 generally suitable · 1 not suitable.
- Q3–4: 3 main features described, generally intelligible, coherent · 2 connected to the picture but meaning obscured in places, limited language · 1 severely limited.
- Q5–10: 3 full, relevant, socially appropriate reply (Q8–10: information accurate), little listener effort, fitting vocabulary, structures do the job · 2 partially effective — incomplete, not fully appropriate or accurate, OR complete but vocabulary limited/inexact or structures need effort; Q8–10 also: right information not separated from irrelevant details, or read out like notes · 1 doesn't answer effectively, or mostly repeats the prompt.
- Q11: 5 clear opinion; support readily intelligible, sustained, coherent; well paced; good control incl. complex structures; effective vocabulary · 4 clear opinion adequately supported; reasons explained though not fully developed; links mostly clear; fairly automatic grammar with limited range; minor delivery lapses · 3 opinion with limited support — at least one reason but little elaboration, repetition, or vagueness; listener effort needed; mostly basic structures; limited vocabulary · 2 opinion without real support; choppy, fragmented · 1 only reads the prompt, no intelligible opinion, or isolated words / L1 mix.
- **Bands:** 190–200 connected, sustained workplace discourse, highly intelligible · 160–180 the same with minor weaknesses that don't interfere; reading aloud highly intelligible · 130–150 relevant responses to opinions and complicated requests, reasons sometimes unclear; reading aloud intelligible · 110–120 limited success, vague or repetitive, long pauses · 80–100 unsuccessful with opinions, often cannot give basic information; reading aloud varies · 60–70 states but cannot support an opinion · 40–50 cannot state an opinion · 0–30 largely unanswered. Score report also rates Pronunciation and Intonation & Stress (Low/Medium/High) from Q1–2.
- **CEFR minimums:** A1 50 / A2 90 / B1 120 / B2 160 / C1 180 (older ETS documents print C1 = 200).
- No per-question weights are published for Speaking either; the estimator's second scenario counts Q11 double — a modelling assumption, not an ETS statement.
- ETS can cancel scores for responses substantially similar to others; generic answers that fit any question score low → templates for structure only.

## Writing — 8 Qs, ~60 min; 0–200 in steps of 10; certified human raters
| Q | Task | Time | Score |
|---|---|---|---|
| 1–5 | One sentence about a picture using 2 given words (forms may change; any order) | 8 min total | 0–3 |
| 6–7 | Reply to an email that sets required tasks ("ask TWO questions and make ONE suggestion") | 10 min each | 0–4 |
| 8 | Opinion essay (directions: typically a minimum of 300 words) | 30 min | 0–5 |

- Q1–5: 3 ONE sentence, no grammatical errors, both key words used appropriately, consistent with the picture · 2 one or more sentences; errors that don't obscure meaning; both words present (form may be inaccurate); consistent with the picture → a second sentence caps the score at 2 · 1 errors interfere with meaning, OR a key word missing, OR not consistent with the picture · 0 blank, not English, keystrokes.
- Q6–7: 4 effectively addresses ALL tasks in multiple sentences; coherent via organization or connectors; tone fits the reader; a few isolated errors · 3 omits or only partly does ONE task; some connectors; some audience awareness; noticeable errors, at most ONE sentence obscured · 2 only ONE task, or two or three done poorly; connections missing; errors obscure meaning in MORE THAN ONE sentence · 1 NONE of the tasks; frequent errors obscure meaning · 0 copies the prompt, rejects/ignores the topic, not English, blank.
- Q8: 5 effectively addresses topic and task; well organized and developed with clearly appropriate explanations, examples, details; unity, progression, coherence; consistent facility — syntactic variety, appropriate word choice, idiomaticity; minor errors · 4 addresses the task well though some points not fully elaborated; generally well organized; occasional redundancy or unclear connection; facility and range with occasional noticeable minor errors that don't interfere with meaning · 3 somewhat developed support; connections occasionally obscured; inconsistent facility that occasionally obscures meaning; OR accurate but limited range · 2 limited development; inadequate organization; insufficient or inappropriate examples; noticeably inappropriate word forms; accumulated errors · 1 serious disorganization or underdevelopment; irrelevant specifics; serious frequent errors · 0 copies the prompt, off-topic, not English, blank.
- **Weights (unverified):** ETS's public explanation says only that the ratings are summed and converted to the 0–200 scale. A weighting of Q1–5 : Q6–7 : Q8 = 1 : 2 : 3 (the essay counts most) is often cited, but it could not be verified as the current operational rule — so the estimator runs two scenarios (plain sum of ratings vs 1 : 2 : 3) and shows the spread.
- **Bands:** 200 clear information, well-developed opinion, natural varied accurate English · 170–190 information effective; opinion writing generally good with one weakness (repetition/unclear connections, or a few minor errors) · 140–160 information, requests, questions effective; opinion support only partly successful · 110–130 partly successful at both; messages omit information or are partly unclear · 90–100 information partly successful; opinion support mostly unsuccessful · 70–80 email tasks not completed · 50–60 limited; serious flaws · 40 very limited · 0–30 parts unanswered.
- **CEFR minimums:** A1 30 / A2 70 / B1 120 / B2 150 / C1 180.

## Target profiles (derived from the descriptors — estimates, present them as such)
- **L&R 550 (B1 floor):** Listening ≈275 + Reading ≈275 — about 60% correct; Parts 1–2 and 5 largely secure.
- **L&R 750:** Listening ≈375–420 + Reading ≈325–380 — roughly three-quarters or more correct on official tests; Listening 400 descriptor (indirect replies, paraphrase) and Reading 350 descriptor (inference, paraphrase, nearby connections) plus the stamina to finish Part 7.
- **L&R 850+:** ≈85–90% correct; Reading 450 descriptor (connecting across texts, idiomatic vocabulary).
- **Speaking 120 (B1):** Q11 at 3, Q5–10 mostly 2–3, read-aloud intelligible. **Speaking 160 (B2):** Q11 consistently 4; Q5–10 mostly 3 (Q9 correction, every Q10 item); Q3–4 at 3; Q1–2 typically 3. **Speaking 180:** Q11 at 4–5, all 3s, delivery highly intelligible.
- **Writing 120 (B1):** Q6–7 at 3, Q1–5 mostly 2–3, Q8 at 2–3. **Writing 150–160 (B2):** Q6–7 consistently 4; Q1–5 mostly 3; Q8 a solid 3 moving to 4. **Writing 170+:** Q8 at 4, everything else near max.

## What the unofficial estimator rests on (`scripts/estimate_scaled.py`)
- **Speaking / Writing:** the coach's integer ratings are averaged per task group, combined under two weighting scenarios, and mapped to 0–200 by interpolating a ladder of anchors taken from the descriptors and target profiles above (e.g. Writing ≈ 120 ↔ Q6–7 at 3 and Q1–5 / Q8 around 2.5; ≈ 155 ↔ Q6–7 at 4, Q8 at 3.5). Margin ±10; an ungraded group is filled pessimistically and optimistically to get the range; under 60% of the weight graded → no number; Speaking without Q1–2 is a ceiling.
- **Listening / Reading:** a rough curve of typical ETS conversion tables (±30), replaced by the learner's own book table when given.
- **Validity:** the ladders are built from published descriptors, not fitted to ETS score reports, so a range is the honest output and a calibration offset (`scoring-protocol.md` section 5) corrects personal bias once real scores exist.
