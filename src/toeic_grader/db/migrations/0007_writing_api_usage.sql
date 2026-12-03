-- Phase W6 (grading through the Claude API): tokens and estimated cost per request for Writing
-- tests. api_usage (0001) does the same for Speaking but references the Speaking sessions table.
-- q is NULL for the summary request.

CREATE TABLE writing_api_usage (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id         TEXT NOT NULL REFERENCES writing_sessions(id) ON DELETE CASCADE,
    q                  INTEGER CHECK (q BETWEEN 1 AND 8),
    model              TEXT NOT NULL,
    input_tokens       INTEGER NOT NULL DEFAULT 0,
    output_tokens      INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    est_cost_usd       REAL,
    created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX idx_writing_api_usage_session ON writing_api_usage(session_id);
