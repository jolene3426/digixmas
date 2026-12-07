import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { readPromoStatus } from '@/lib/promo-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const MAX_TOKEN_LENGTH = 128;
// Only these states may leave the server; a claimed-by-you link must never be
// reported as a bare "claimed", or the owner would think someone else got it.
const PUBLIC_STATES = new Set(['valid', 'expired', 'claimed', 'claimed-by-you', 'invalid', 'unavailable']);

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' } });

export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const body = await request.json().catch(() => null);
  const token = typeof body?.token === 'string' && body.token.length <= MAX_TOKEN_LENGTH ? body.token.trim() : '';
  if (!token) return reply({ state: 'invalid' });
  // A session only ever upgrades "claimed" to "claimed-by-you" for its own
  // address; the response never names the holder of a link.
  const email = (await auth())?.user?.email ?? null;
  const db = sql() as unknown as SubmissionDatabase;
  try {
    const status = await readPromoStatus(db, token, email, new Date());
    return reply(PUBLIC_STATES.has(status.state) ? status : { state: 'invalid' });
  } catch (error) {
    // Never log the token or the request; only the failure class.
    console.error('Promo status lookup failed:', error instanceof Error ? error.message : 'unknown');
    return reply({ error: 'status-unavailable' }, 503);
  }
}
