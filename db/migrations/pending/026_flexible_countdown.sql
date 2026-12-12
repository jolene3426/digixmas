-- Review only. Move up one directory before using the migration runner.
ALTER TABLE digixmas.gifts ADD COLUMN allow_early_start boolean NOT NULL DEFAULT false;
ALTER TABLE digixmas.recipient_settings ADD COLUMN start_date date
  CHECK (start_date <= DATE '2026-12-19');
