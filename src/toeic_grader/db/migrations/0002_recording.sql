-- Phase 1: recording metadata, post-window tail recording and overrun flag.

ALTER TABLE sessions ADD COLUMN exam_title TEXT;
ALTER TABLE sessions ADD COLUMN completed_at TEXT;

ALTER TABLE items ADD COLUMN expected_resp_s REAL;
ALTER TABLE items ADD COLUMN tail_path TEXT;
ALTER TABLE items ADD COLUMN tail_duration_s REAL;
ALTER TABLE items ADD COLUMN overrun_s REAL;
ALTER TABLE items ADD COLUMN client_meta_json TEXT;
ALTER TABLE items ADD COLUMN recorded_at TEXT;

INSERT OR IGNORE INTO learners (id, display_name) VALUES ('default', 'Học viên');
