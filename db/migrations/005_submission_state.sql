-- Submit attempts contain identifiers and state, never recoverable gift content.
CREATE TABLE digixmas.submissions (
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  gift_code text PRIMARY KEY CHECK (gift_code ~ '^[abcdefghijkmnpqrstuvwxyz2-9]{12}$'),
  sender_email text NOT NULL,
  status text NOT NULL CHECK (status IN ('preparing', 'succeeded', 'failed')),
  payload_hmac text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  acknowledged_at timestamptz
);
CREATE INDEX submissions_by_sender ON digixmas.submissions (sender_email, sequence DESC);
ALTER TABLE digixmas.gift_content ADD COLUMN details jsonb NOT NULL DEFAULT '{}'::jsonb;
