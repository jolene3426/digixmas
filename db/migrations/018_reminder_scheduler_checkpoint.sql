-- One resumable scan; its lease prevents overlapping scheduled invocations.
CREATE TABLE digixmas.reminder_scheduler_checkpoint (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  cursor text,
  lease_token text,
  lease_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
