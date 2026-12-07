import { sql } from '@/lib/db';
import { makePromoToken, promoTokenHash } from '@/lib/promo-store';

// Local-preview-only helper: mints a promo code straight into the throwaway
// database so browser-level checks can walk the real claim flow. Production
// never sees this file -- the local harness copies it into its temp worktree.
export async function POST() {
  const token = makePromoToken();
  await sql`INSERT INTO digixmas.promo_codes
              (token_hash, batch, label, created_by, bonus_calendars, expires_at)
            VALUES (${promoTokenHash(token)}, 'local-preview', 'local preview',
                    'local-preview', 2, now() + interval '30 days')`;
  return Response.json({ token });
}
