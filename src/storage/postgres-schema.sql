-- Apply only to a verified, isolated DigiXmas database; not the legacy Neon schema.
CREATE TABLE profiles (user_id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE calendars (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  share_token_hash TEXT NOT NULL UNIQUE,
  receiver_id TEXT,
  bound_at TEXT,
  recipient_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft', 'shared')),
  timezone TEXT NOT NULL,
  receiver_binding_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX calendars_by_sender ON calendars (sender_id);
CREATE INDEX calendars_by_receiver ON calendars (receiver_id);
CREATE TABLE reminder_consents (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL,
  consent BOOLEAN NOT NULL,
  PRIMARY KEY (calendar_id, receiver_id)
);
CREATE TABLE gifts (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  gift_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  gift_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft', 'scheduled', 'shared')),
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  audio TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}',
  version TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (calendar_id, gift_id)
);
CREATE TABLE progress (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  gift_id INTEGER NOT NULL,
  opened_at TEXT,
  hanging_at TEXT,
  PRIMARY KEY (calendar_id, gift_id)
);
CREATE TABLE media (
  id TEXT PRIMARY KEY,
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'audio')),
  mime_type TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at TEXT NOT NULL
);
