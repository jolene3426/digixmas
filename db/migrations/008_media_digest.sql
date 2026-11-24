-- A media identifier is tied to one file; old staged entries remain unusable until re-uploaded.
ALTER TABLE digixmas.submission_media ADD COLUMN sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$');
