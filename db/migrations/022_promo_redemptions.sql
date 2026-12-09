-- One row per "a token was entered"; a single success per account, on purpose.
CREATE TABLE digixmas.promo_redemptions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  promo_code_id bigint NOT NULL REFERENCES digixmas.promo_codes (id) ON DELETE RESTRICT,
  email text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('invalid', 'expired', 'already-claimed', 'claimed')),
  bonus_calendars integer NOT NULL DEFAULT 0 CHECK (bonus_calendars >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX promo_redemptions_by_email ON digixmas.promo_redemptions (lower(email), created_at DESC);
