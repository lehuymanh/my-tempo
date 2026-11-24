-- Initial schema (Phase 0). Later phases add new numbered files instead of editing this one.

CREATE TABLE learners (
    id            TEXT PRIMARY KEY,
    display_name  TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE sessions (
    id          TEXT PRIMARY KEY,
    learner_id  TEXT NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    test_id     TEXT NOT NULL,
    mode        TEXT NOT NULL CHECK (mode IN ('pack', 'video')),
    status      TEXT NOT NULL DEFAULT 'recorded'
                CHECK (status IN ('recorded', 'analyzed', 'graded')),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_sessions_learner ON sessions(learner_id, created_at);

CREATE TABLE items (
    session_id          TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    q                   INTEGER NOT NULL CHECK (q BETWEEN 1 AND 11),
    task                TEXT NOT NULL CHECK (task IN ('read_aloud', 'describe_picture',
                            'respond_questions', 'respond_info', 'express_opinion')),
    audio_path          TEXT,
    duration_s          REAL,
    quality_flags_json  TEXT NOT NULL DEFAULT '[]',
    evidence_path       TEXT,
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'recorded', 'analyzed', 'failed')),
    PRIMARY KEY (session_id, q)
);

CREATE TABLE item_grades (
    session_id    TEXT NOT NULL,
    q             INTEGER NOT NULL,
    grade_json    TEXT NOT NULL,
    grader        TEXT NOT NULL CHECK (grader IN ('mcp', 'api')),
    model         TEXT,
    needs_review  INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, q),
    FOREIGN KEY (session_id, q) REFERENCES items(session_id, q) ON DELETE CASCADE
);

CREATE TABLE session_summaries (
    session_id    TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    summary_json  TEXT NOT NULL,
    raw_total     INTEGER NOT NULL CHECK (raw_total BETWEEN 0 AND 41),
    scaled_low    INTEGER NOT NULL CHECK (scaled_low BETWEEN 0 AND 200),
    scaled_high   INTEGER NOT NULL CHECK (scaled_high BETWEEN 0 AND 200),
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    CHECK (scaled_low <= scaled_high)
);

CREATE TABLE api_usage (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id         TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    q                  INTEGER,
    model              TEXT NOT NULL,
    input_tokens       INTEGER NOT NULL DEFAULT 0,
    output_tokens      INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    est_cost_usd       REAL,
    created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE real_scores (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    learner_id      TEXT NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
    test_date       TEXT NOT NULL,
    speaking_score  INTEGER NOT NULL CHECK (speaking_score BETWEEN 0 AND 200
                                            AND speaking_score % 10 = 0),
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
