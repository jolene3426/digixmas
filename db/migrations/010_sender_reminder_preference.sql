-- One calendar's sender may opt out of its one-time unbound reminder.
ALTER TABLE digixmas.gifts ADD COLUMN sender_reminders_enabled boolean NOT NULL DEFAULT true;
