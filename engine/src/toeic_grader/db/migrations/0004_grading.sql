-- Phase 3: grading through MCP (and later the API). Re-grading keeps the previous grade.

CREATE TABLE grade_history (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id    TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    q             INTEGER NOT NULL,
    grade_json    TEXT NOT NULL,
    grader        TEXT NOT NULL,
    model         TEXT,
    graded_at     TEXT NOT NULL,
    replaced_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_grade_history_session ON grade_history(session_id, q);

ALTER TABLE sessions ADD COLUMN graded_at TEXT;
