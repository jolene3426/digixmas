-- Empty until verified legacy calendars have been migrated; never stores raw share links.
CREATE TABLE digixmas.legacy_share_aliases (
  legacy_calendar_id text PRIMARY KEY,
  share_digest text NOT NULL UNIQUE,
  gift_code text NOT NULL REFERENCES digixmas.gifts(gift_code)
);
