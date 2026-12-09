import { isDbConfigured, sql } from '../../../../lib/db';
import { runReminderBatch } from '../../../../lib/reminder-runner';
import { configuredReminderProvider } from '../../../../lib/reminder-provider-config';
import type { SubmissionDatabase } from '../../../../lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return reply({ error: 'unauthenticated' }, 401);
  if (!isDbConfigured()) return reply({ error: 'reminders-not-ready' }, 503);
  const cursor = new URL(request.url).searchParams.get('cursor');
  if (cursor !== null && !/^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/.test(cursor)) return reply({ error: 'invalid-cursor' }, 400);
  try {
    const provider = configuredReminderProvider(process.env);
    if (!provider) return reply({ error: 'reminders-not-ready' }, 503);
    return reply(await runReminderBatch(sql() as unknown as SubmissionDatabase, provider, new Date(), cursor));
  } catch { return reply({ error: 'reminders-unavailable' }, 503); }
}
