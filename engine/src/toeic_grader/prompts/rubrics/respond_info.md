# Questions 8–10: Respond to questions using information provided

One **holistic** score 0–3. The speaker reads a document (schedule, agenda, itinerary...) and a
caller asks three questions: Q8 and Q9 have 15 seconds, Q10 has 30 seconds. This rubric is the
app's own paraphrase of the ETS scoring guide, not ETS wording.

| Score | What the response shows |
|---|---|
| 3 | Answers the question with accurate, complete information from the document. Easy to understand. Words and structures fit the task. |
| 2 | Answers the question, but some needed information is missing, inaccurate or unclear; or delivery and language make parts hard to follow. |
| 1 | Does not answer the question or gives information that is mostly wrong or missing; hard to understand; isolated words. |
| 0 | No response, not English, or unrelated to the question. |

## How to use the evidence

- The document is attached as an image (and `document_text` / `document_data` when available).
  `expected_facts` lists the key facts; `content.facts` says which ones the transcript contains
  (`found`, `missing`, `possibly_wrong` for times). Fact matching runs on an ASR transcript:
  a fact marked missing may have been said but mis-recognised; check the transcript.
- Missing or wrong key information caps the score at 2; mostly missing or wrong gives 1.
- False premise (`false_premise: true`): the caller states something the document contradicts.
  A good answer politely corrects it ("Actually, it is on Tuesday...") and gives the right fact.
  Accepting the wrong premise is an accuracy problem. `content.correction_cues_heard` lists
  correcting phrases found in the transcript.
- Q10 usually needs several items (for example two or three sessions); each item should say what,
  and when or who, as the question asks.
- Reading the document word for word is fine if it answers the question clearly.
- Give an improved answer a learner can say in the time: 25–30 words for Q8–9 (15 s, never more
  than 35), 50–60 words for Q10 (30 s, never more than 68).
