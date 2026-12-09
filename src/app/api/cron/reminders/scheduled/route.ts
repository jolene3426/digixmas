import { isDbConfigured, sql } from '../../../../../lib/db';
import { configuredReminderProvider } from '../../../../../lib/reminder-provider-config';
import { runReminderScheduler } from '../../../../../lib/reminder-scheduler';
import type { SubmissionDatabase } from '../../../../../lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  const secret = process.env.REMINDER_SCHEDULE_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return reply({ error: 'unauthenticated' }, 401);
  if (!isDbConfigured()) return reply({ error: 'reminders-not-ready' }, 503);
  try {
    const provider = configuredReminderProvider(process.env);
    if (!provider) return reply({ error: 'reminders-not-ready' }, 503);
    return reply(await runReminderScheduler(sql() as unknown as SubmissionDatabase, provider));
  } catch { return reply({ error: 'reminders-unavailable' }, 503); }
}
