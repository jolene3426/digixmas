-- Store the sender's chosen timezone and unique reminder intents without email contents.
ALTER TABLE digixmas.gifts ADD COLUMN sender_timezone text;
CREATE TABLE digixmas.reminder_outbox (
  gift_code text NOT NULL REFERENCES digixmas.gifts(gift_code),
  kind text NOT NULL CHECK (kind IN ('sender_unbound', 'start', 'catchup', 'final')),
  day smallint NOT NULL CHECK (day BETWEEN 0 AND 7),
  status text NOT NULL CHECK (status IN ('queued', 'sending', 'sent', 'unknown', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gift_code, kind, day)
);
