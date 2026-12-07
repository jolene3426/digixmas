import { sql } from '@/lib/db';
import { makePromoToken, promoTokenHash } from '@/lib/promo-store';

// Local-preview-only helper: mints a promo code straight into the throwaway
// database so browser-level checks can walk the real claim flow. Production
// never sees this file -- the local harness copies it into its temp worktree.
//
// `sql` in src/lib/db.ts is a function that RETURNS the tagged-template query
// helper. Tagging on the imported name (`sql\`...\``) calls it with the template
// strings array as its first positional argument, which the NeonQueryFunction
// signature rejects — and next build type-checks this file, so the CI gate
// caught it. Bind the helper first, then tag on that.
export async function POST() {
  const token = makePromoToken();
  const db = sql();
  await db`INSERT INTO digixmas.promo_codes
              (token_hash, batch, label, created_by, bonus_calendars, expires_at)
            VALUES (${promoTokenHash(token)}, 'local-preview', 'local preview',
                    'local-preview', 2, now() + interval '30 days')`;
  return Response.json({ token });
}
