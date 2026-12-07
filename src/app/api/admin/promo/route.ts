import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { adminEmails, createPromoBatch } from '@/lib/promo-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * Admin-only batch issuing. The raw tokens are returned in this response body
 * once and never stored, logged or readable again.
 */
export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  if (!adminEmails(process.env).has(email.toLowerCase())) return reply({ error: 'forbidden' }, 403);
  const body = await request.json().catch(() => null);
  const expiresAt = new Date(typeof body?.expiresAt === 'string' ? body.expiresAt : '');
  const count = Number(body?.count ?? 0);
  try {
    const batch = await createPromoBatch(sql() as unknown as SubmissionDatabase, {
      batch: String(body?.batch ?? ''),
      label: typeof body?.label === 'string' ? body.label : null,
      count,
      createdBy: email,
      bonusCalendars: body?.bonusCalendars === undefined ? undefined : Number(body.bonusCalendars),
      expiresAt,
    });
    return reply({ batch: String(body.batch), count: batch.tokens.length, bonusCalendars: batch.bonusCalendars, tokens: batch.tokens }, 201);
  } catch (error) {
    if (error instanceof RangeError) return reply({ error: 'invalid-body', message: error.message }, 400);
    throw error;
  }
}
