-- Phase 5-PA PA4: the learner marks a flagged phone as correct ("Âm này đúng").
-- Kept to measure false alarms on Vietnamese speakers and tune the threshold later.

CREATE TABLE phone_feedback (
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    q           INTEGER NOT NULL,
    start_s     REAL NOT NULL,
    phone       TEXT NOT NULL,
    word        TEXT NOT NULL,
    heard       TEXT,
    p_error     REAL,
    verdict     TEXT NOT NULL CHECK (verdict IN ('correct')),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (session_id, q, start_s, phone)
);
