-- Staging records hold only media identifiers and metadata, not gift drafts.
CREATE TABLE digixmas.submission_media (
  media_id text PRIMARY KEY CHECK (media_id ~ '^[A-Za-z0-9_-]{16,128}$'),
  gift_code text NOT NULL REFERENCES digixmas.submissions(gift_code),
  sender_email text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo', 'audio')),
  content_type text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'ready')),
  size_bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX submission_media_by_gift ON digixmas.submission_media (gift_code, sender_email);
