import 'server-only';
import type { SubmissionDatabase } from './submission-store';

export async function getEventConsent(db: SubmissionDatabase, email: string): Promise<boolean> {
  const [row] = await db.query('SELECT consented_at IS NOT NULL AND (revoked_at IS NULL OR consented_at > revoked_at) AS consent FROM digixmas.event_consents WHERE email=$1', [email]);
  return row?.consent === true;
}

export async function setEventConsent(db: SubmissionDatabase, email: string, consent: boolean): Promise<boolean> {
  const [row] = await db.query(`INSERT INTO digixmas.event_consents (email,consented_at,revoked_at)
    VALUES ($1, CASE WHEN $2 THEN now() ELSE NULL END, CASE WHEN $2 THEN NULL ELSE now() END)
    ON CONFLICT (email) DO UPDATE SET
      consented_at = CASE WHEN $2 AND (digixmas.event_consents.consented_at IS NULL OR digixmas.event_consents.revoked_at IS NOT NULL) THEN now() ELSE digixmas.event_consents.consented_at END,
      revoked_at = CASE WHEN $2 THEN NULL WHEN digixmas.event_consents.revoked_at IS NULL THEN now() ELSE digixmas.event_consents.revoked_at END,
      updated_at = now()
    RETURNING consented_at IS NOT NULL AND (revoked_at IS NULL OR consented_at > revoked_at) AS consent`, [email, consent]);
  return row?.consent === true;
}
