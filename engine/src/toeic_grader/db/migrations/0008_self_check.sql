-- P1b / G6: learner rubric self-check records for Speaking and Writing sessions
-- so self-study works completely offline without waiting for AI / MCP grading.

CREATE TABLE speaking_self_checks (
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    q           INTEGER NOT NULL CHECK (q BETWEEN 1 AND 11),
    checks_json TEXT NOT NULL DEFAULT '[]',
    self_score  INTEGER CHECK (self_score IS NULL OR self_score BETWEEN 0 AND 6),
    note        TEXT NOT NULL DEFAULT '',
    needs_retry INTEGER NOT NULL DEFAULT 0 CHECK (needs_retry IN (0, 1)),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, q)
);

CREATE TABLE writing_self_checks (
    session_id  TEXT NOT NULL REFERENCES writing_sessions(id) ON DELETE CASCADE,
    q           INTEGER NOT NULL CHECK (q BETWEEN 1 AND 8),
    checks_json TEXT NOT NULL DEFAULT '[]',
    self_score  INTEGER CHECK (self_score IS NULL OR self_score BETWEEN 0 AND 5),
    note        TEXT NOT NULL DEFAULT '',
    needs_retry INTEGER NOT NULL DEFAULT 0 CHECK (needs_retry IN (0, 1)),
    updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, q)
);
