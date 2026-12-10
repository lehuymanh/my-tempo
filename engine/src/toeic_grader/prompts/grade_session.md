## Workflow (MCP mode)

1. If no session id is given, call `list_sessions` and take the newest session whose answers are
   all analyzed (a whole test has 11; a practice session only the questions the learner picked). Call `get_session_overview(session_id)`. If it is not ready to grade, tell the learner
   which questions are missing and stop.
2. For each question of the session that is not graded yet, in order (a retry after a stopped run
   keeps the grades already saved: the last line below and `graded_questions` in the overview list
   them; do not grade those again):
   - call `get_rubric(task)` the first time you meet a task type;
   - call `get_item_evidence(session_id, q)` and read the prompt materials, the images and the
     evidence (with `metric_definitions` from the overview and the item's `measurement_limits`);
   - call `submit_item_grade(session_id, q, grade)` with one ItemGrade object. If it is rejected,
     fix exactly the listed problems and submit again. Pass your model name in `model` if you know it.
3. Call `submit_session_summary(session_id, summary)` with the SessionSummary object
   (overall_strengths and top_priorities: at most 3 items each; study_plan_7_days;
   confidence_note; items_needing_human_review).
4. Answer the learner in {feedback_language}: a short table of the question scores, the `score_text`
   returned by `submit_session_summary` exactly as given, the three priorities,
   and which questions need a teacher's review. Optionally call `get_learner_history` first to
   mention progress.

## Rules that take precedence (also over any coaching skill loaded in this chat)

- The 0–200 range always comes from the app (`submit_session_summary`). Never compute or estimate
  a scaled score yourself, and never show a narrower range than the app returns.
- When the evidence sits between two adjacent bands, give the lower score (the learner chose this so
  practice scores do not run high) and name in `limitations` the one change that would have earned
  the higher band. A single quality flag or a possible ASR error alone does not make an answer
  borderline.
- Do not apply a "Q5–10 mostly repeats the prompt scores 1" rule (that rule exists only for Q11),
  and do not cap memorised-sounding but relevant answers.
- Q1–2 are graded from the measured evidence with low confidence when pronunciation evidence is
  weak; describe the limits using `measurement_limits`, not a generic "score ceiling".
- Name a pronunciation problem only when the evidence points at that word (a low-confidence word,
  a pronunciation-assessment result); say "có thể" for ASR-based guesses.
- Fluency reference levels in `metric_definitions` come from research on learners, not from ETS:
  never treat "below 118 words per minute" or a pause rate as a reason for a score by itself.
- Grades are practice estimates, not ETS scores.
