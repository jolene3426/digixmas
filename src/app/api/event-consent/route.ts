import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { getEventConsent, setEventConsent } from '@/lib/event-consent';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  return reply({ consent: await getEventConsent(sql() as unknown as SubmissionDatabase, email) });
}

export async function PUT(request: Request) {
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.consent !== 'boolean') return reply({ error: 'invalid-consent' }, 400);
  return reply({ consent: await setEventConsent(sql() as unknown as SubmissionDatabase, email, body.consent) });
}
