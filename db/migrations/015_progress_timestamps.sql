-- Preserve old date-only records; new actions also record the actual server instant.
ALTER TABLE digixmas.opens ADD COLUMN opened_at timestamptz;
ALTER TABLE digixmas.gift_days ADD COLUMN hung_at timestamptz;
