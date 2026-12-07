import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { diagnoseClaimFailure, readPromoStatus, redeemPromoCode } from '@/lib/promo-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const MAX_TOKEN_LENGTH = 128;

// Every reply is private: the link itself must never be cached, referenced or
// indexed by a browser, proxy or crawler.
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' },
  });

export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);

  // The email comes from the session and nowhere else. A body that carries an
  // email is simply ignored, so a caller cannot credit a link to someone else.
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);

  const body = await request.json().catch(() => null);
  const token = typeof body?.token === 'string' && body.token.length <= MAX_TOKEN_LENGTH ? body.token.trim() : '';
  if (!token) return reply({ state: 'invalid' }, 400);

  const db = sql() as unknown as SubmissionDatabase;
  const now = new Date();
  try {
    const result = await redeemPromoCode(db, email, token, now);
    if (result.outcome === 'claimed') return reply({ state: 'claimed', bonusCalendars: result.bonusCalendars });
    if (result.outcome === 'already-claimed') {
      // Already yours is a success. Otherwise the link may be held by someone
      // else, or this account may have burnt a different link already -- the
      // two refusals look different to the user but never name anyone.
      const status = await readPromoStatus(db, token, email, now);
      if (status.state === 'claimed-by-you') return reply({ state: 'claimed-by-you', bonusCalendars: status.bonusCalendars });
      const reason = await diagnoseClaimFailure(db, token, email, now);
      if (reason === 'account-already-used') return reply({ state: 'account-already-used' }, 409);
      return reply({ state: 'claimed' }, 409);
    }
    if (result.outcome === 'expired') return reply({ state: 'expired' }, 410);
    return reply({ state: 'invalid' }, 404);
  } catch (error) {
    // The single statement rolled back, so re-read to explain the refusal
    // instead of guessing. No token, email or SQL text goes to the log.
    console.error('Promo claim failed:', error instanceof Error ? error.message : 'unknown');
    try {
      const reason = await diagnoseClaimFailure(db, token, email, now);
      if (reason === 'claimed-by-you') return reply({ state: 'claimed-by-you' }, 200);
      if (reason === 'account-already-used') return reply({ state: 'account-already-used' }, 409);
      if (reason === 'claimed') return reply({ state: 'claimed' }, 409);
      if (reason === 'expired') return reply({ state: 'expired' }, 410);
      return reply({ state: 'invalid' }, 404);
    } catch {
      return reply({ error: 'claim-unavailable' }, 503);
    }
  }
}
