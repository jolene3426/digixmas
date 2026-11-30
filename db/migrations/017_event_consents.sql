-- Separate optional event consent from gift reminder consent.
CREATE TABLE digixmas.event_consents (
  email text PRIMARY KEY,
  consented_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
