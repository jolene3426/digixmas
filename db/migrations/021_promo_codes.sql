-- Promo codes for the friends-and-family calendar bonus.
-- Only the sha256 hex of a 256-bit random token is stored; the raw token is
-- never persisted, never returned by any API and never written to a log.
CREATE TABLE digixmas.promo_codes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  batch text NOT NULL CHECK (length(batch) BETWEEN 1 AND 60),
  label text CHECK (label IS NULL OR length(label) <= 80),
  created_by text NOT NULL,
  bonus_calendars integer NOT NULL DEFAULT 2 CHECK (bonus_calendars BETWEEN 1 AND 20),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  claimed_by_email text,
  claimed_at timestamptz,
  CHECK ((claimed_by_email IS NULL) = (claimed_at IS NULL))
);
CREATE UNIQUE INDEX promo_codes_one_claim_per_account ON digixmas.promo_codes (lower(claimed_by_email)) WHERE claimed_by_email IS NOT NULL;
CREATE INDEX promo_codes_by_batch ON digixmas.promo_codes (batch);
