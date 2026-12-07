import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { adminEmails, readQuota } from '@/lib/promo-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  const quota = await readQuota(sql() as unknown as SubmissionDatabase, email);
  return reply({ ...quota, isAdmin: adminEmails(process.env).has(email.toLowerCase()) });
}
