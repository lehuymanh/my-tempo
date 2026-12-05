-- Phase W (TOEIC Writing): practice sessions and typed answers. Kept apart from the Speaking
-- tables, whose CHECK constraints only know questions 1-11 and the speaking tasks.

CREATE TABLE writing_sessions (
    id            TEXT PRIMARY KEY,
    learner_id    TEXT NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    exam_id       TEXT NOT NULL,
    test_id       TEXT NOT NULL,
    exam_title    TEXT,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    completed_at  TEXT,
    graded_at     TEXT
);
CREATE INDEX idx_writing_sessions_learner ON writing_sessions(learner_id, created_at);

CREATE TABLE writing_answers (
    session_id  TEXT NOT NULL REFERENCES writing_sessions(id) ON DELETE CASCADE,
    q           INTEGER NOT NULL CHECK (q BETWEEN 1 AND 8),
    task        TEXT NOT NULL CHECK (task IN ('write_sentence', 'respond_email', 'opinion_essay')),
    answer      TEXT NOT NULL DEFAULT '',
    active_s    REAL NOT NULL DEFAULT 0,  -- seconds the question was on screen
    saved_at    TEXT,
    PRIMARY KEY (session_id, q)
);

-- Grades from Claude (MCP now, API mode later) and the summary with the app-computed range.
CREATE TABLE writing_grades (
    session_id    TEXT NOT NULL REFERENCES writing_sessions(id) ON DELETE CASCADE,
    q             INTEGER NOT NULL CHECK (q BETWEEN 1 AND 8),
    grade_json    TEXT NOT NULL,
    grader        TEXT NOT NULL CHECK (grader IN ('mcp', 'api')),
    model         TEXT,
    needs_review  INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, q)
);

CREATE TABLE writing_summaries (
    session_id    TEXT PRIMARY KEY REFERENCES writing_sessions(id) ON DELETE CASCADE,
    summary_json  TEXT NOT NULL,
    raw_total     INTEGER NOT NULL CHECK (raw_total BETWEEN 0 AND 28),
    scaled_low    INTEGER NOT NULL CHECK (scaled_low BETWEEN 0 AND 200),
    scaled_high   INTEGER NOT NULL CHECK (scaled_high BETWEEN 0 AND 200),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    CHECK (scaled_low <= scaled_high)
);
