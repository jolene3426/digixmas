-- Flexible countdowns begin on the recipient's claim date, including after December 19.
ALTER TABLE digixmas.recipient_settings DROP CONSTRAINT IF EXISTS recipient_settings_start_date_check;
