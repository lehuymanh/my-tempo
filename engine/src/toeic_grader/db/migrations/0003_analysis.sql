-- Phase 2: evidence pipeline bookkeeping.

ALTER TABLE items ADD COLUMN analyzed_at TEXT;
ALTER TABLE items ADD COLUMN analysis_error TEXT;
ALTER TABLE items ADD COLUMN pipeline_version TEXT;
ALTER TABLE items ADD COLUMN analysis_seconds REAL;

ALTER TABLE sessions ADD COLUMN analyzed_at TEXT;
