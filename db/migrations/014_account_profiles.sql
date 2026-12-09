-- One immutable display name per login account; existing calendar data is unchanged.
CREATE TABLE digixmas.account_profiles (
  email text PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
