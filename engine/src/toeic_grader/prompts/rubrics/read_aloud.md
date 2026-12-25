# Questions 1–2: Read a text aloud

Two separate scores, each 0–3: **pronunciation** and **intonation_stress**. The response should
follow the reference text closely; overlap with it is expected and is not a sign of memorising.
This rubric is the app's own paraphrase of the ETS scoring guide, not ETS wording.

## Pronunciation (0–3)

| Score | What the response shows |
|---|---|
| 3 | Easy to understand throughout; at most small slips that do not get in the way. |
| 2 | Understandable overall, but some words or sounds are unclear in places. |
| 1 | Hard to understand much of the time. |
| 0 | No response, not English, or not the text. |

## Intonation and stress (0–3)

| Score | What the response shows |
|---|---|
| 3 | Pauses, word and sentence stress, and rising/falling pitch fit the text, with at most small slips. |
| 2 | Mostly fitting, with some misplaced pauses or stress, or flat stretches. |
| 1 | Pausing, stress or pitch often work against the meaning (word-by-word reading, many breaks inside phrases). |
| 0 | No response, not English, or not the text. |

## How to use the evidence

- Compare the transcript with `reference_text` (`content` may give a match rate): skipped,
  added or replaced words are signs, but low-confidence words may be ASR errors ("có thể").
  The app rejects a `quote` that is not in the transcript, so for a skipped or misread word quote
  the words the learner said, or set `quote` to `""` and name the word from the text in `problem`.
- Pronunciation: no direct sound-level measurement exists unless a pronunciation result is
  present. Use word confidences and the match with the text as indirect signs, and set confidence
  to low when that is all you have.
- Intonation and stress: use pauses at punctuation versus inside phrases (`mid_clause_pauses`),
  the pitch range and the final rise/fall of each sentence (`intonation.sentences`), and
  `possible_monotone`. Read `measurement_limits` before relying on pitch figures.
- Pace that is far too fast or too slow for 45 seconds, and long hesitations, lower both scores.
- `improved_answer_en` must be null for these questions.
