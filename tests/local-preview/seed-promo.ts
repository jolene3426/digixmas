import { randomBytes } from 'node:crypto';
import { sql } from '@/lib/db';
import { promoTokenHash } from '@/lib/promo-store';

// Local-preview-only helper: mints a promo code straight into the throwaway
// database so the browser-level tests can walk the real claim flow without any
// hand-rolled SQL in bash. Never shipped to production: the local harness only
// copies this file into its temporary worktree.
export async function POST() {
  const token = randomBytes(16).toString('hex');
  await sql`INSERT INTO digixmas.promo_codes
              (token_hash, batch, label, created_by, bonus_calendars, expires_at)
            VALUES (${promoTokenHash(token)}, 'local-preview', 'local preview',
                    'local-preview', 2, now() + interval '30 days')`;
  return Response.json({ token });
}
