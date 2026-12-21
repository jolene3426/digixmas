-- Keep one entitlement ledger for both providers. Only WeChat can issue CNY rows.
ALTER TABLE digixmas.polar_orders DROP CONSTRAINT polar_orders_currency_check;
ALTER TABLE digixmas.polar_orders ADD CONSTRAINT polar_orders_currency_check
  CHECK (currency IN ('USD','TWD') OR
    (currency='CNY' AND id LIKE 'wx:%' AND product_id='wx-unlimited' AND amount=990));

CREATE TABLE digixmas.wechat_checkouts (
  id text PRIMARY KEY,
  account_email text NOT NULL,
  amount integer NOT NULL CHECK (amount=990),
  prepay_id text,
  transaction_id text UNIQUE,
  paid_at timestamptz,
  expires_at timestamptz NOT NULL,
  closed boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX one_pending_wechat_checkout ON digixmas.wechat_checkouts(account_email)
  WHERE NOT closed AND transaction_id IS NULL;

CREATE TABLE digixmas.wechat_refunds (
  refund_id text PRIMARY KEY,
  checkout_id text NOT NULL REFERENCES digixmas.wechat_checkouts(id),
  amount integer NOT NULL CHECK (amount BETWEEN 1 AND 990)
);
