import { sql } from '@/lib/db';
import { makePromoToken, promoTokenHash } from '@/lib/promo-store';

// Local-preview-only helper: mints a promo code straight into the throwaway
// database so browser-level checks can walk the real claim flow. Production
// never sees this file -- the local harness copies it into its temp worktree.
//
// Uses the same `db.query(text, params)` form as `src/lib/promo-store.ts`.
// The tagged-template form binds `now() + interval '30 days'` as a parameter
// under the Neon HTTP driver, which silently stores the wrong value, so the
// expiry is computed in JS and passed as `$5`.
export async function POST() {
  const token = makePromoToken();
  const db = sql();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await db.query(
    `INSERT INTO digixmas.promo_codes
       (token_hash, batch, label, created_by, bonus_calendars, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [promoTokenHash(token), 'local-preview', 'local preview', 'local-preview', 2, expiresAt],
  );
  return Response.json({ token });
}
