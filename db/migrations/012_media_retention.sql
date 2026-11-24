-- Persist physical deletion completion; content and calendar records are preserved.
ALTER TABLE digixmas.submission_media ADD COLUMN retired_at timestamptz;
CREATE INDEX submission_media_retention ON digixmas.submission_media (retired_at, gift_code);
