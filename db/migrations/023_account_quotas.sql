-- Quotas are additive credits, not balances to decrement: rows are never
-- deleted, so a failed send can never silently burn someone's allowance.
CREATE TABLE digixmas.account_quotas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL,
  source text NOT NULL CHECK (source IN ('signup', 'promo', 'admin')),
  bonus_calendars integer NOT NULL DEFAULT 0 CHECK (bonus_calendars BETWEEN 0 AND 20),
  promo_redemption_id bigint UNIQUE REFERENCES digixmas.promo_redemptions (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source <> 'promo' OR promo_redemption_id IS NOT NULL)
);
CREATE INDEX account_quotas_by_email ON digixmas.account_quotas (lower(email));
