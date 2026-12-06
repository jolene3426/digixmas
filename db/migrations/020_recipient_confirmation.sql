ALTER TABLE digixmas.reminder_outbox DROP CONSTRAINT reminder_outbox_kind_check;
ALTER TABLE digixmas.reminder_outbox ADD CONSTRAINT reminder_outbox_kind_check CHECK (kind IN ('sender_done', 'sender_unbound', 'start', 'catchup', 'final', 'recipient_confirm'));
ALTER TABLE digixmas.reminder_outbox ADD COLUMN language text CHECK (language IS NULL OR language IN ('zh', 'en'));
