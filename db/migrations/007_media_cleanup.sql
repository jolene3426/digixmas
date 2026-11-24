-- Keep a durable cleanup cursor so delayed uploads to a failed submission can be swept again.
ALTER TABLE digixmas.submission_media ADD COLUMN cleanup_checked_at timestamptz;
CREATE INDEX submission_media_cleanup ON digixmas.submission_media (cleanup_checked_at NULLS FIRST, created_at);
