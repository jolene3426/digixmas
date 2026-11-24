import { isDbConfigured, sql } from '../../../../lib/db';
import { createReminderRenderer } from '../../../../lib/reminder-copy';
import { runReminderBatch } from '../../../../lib/reminder-runner';
import { createResendProvider } from '../../../../lib/resend-provider';
import type { SubmissionDatabase } from '../../../../lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return reply({ error: 'unauthenticated' }, 401);
  if (process.env.REMINDER_EMAIL_ENABLED !== 'true') return reply({ error: 'reminders-not-ready' }, 503);
  const key = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM, replyTo = process.env.RESEND_REPLY_TO, copy = process.env.REMINDER_COPY_JSON, origin = process.env.APP_ORIGIN, authSecret = process.env.AUTH_SECRET;
  if (!isDbConfigured() || !key || !from || !replyTo || !copy || !origin || !authSecret) return reply({ error: 'reminders-not-ready' }, 503);
  const cursor = new URL(request.url).searchParams.get('cursor');
  if (cursor !== null && !/^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/.test(cursor)) return reply({ error: 'invalid-cursor' }, 400);
  try {
    const render = createReminderRenderer(copy, origin, authSecret);
    const provider = createResendProvider({ apiKey: key, from, replyTo, render });
    return reply(await runReminderBatch(sql() as unknown as SubmissionDatabase, provider, new Date(), cursor));
  } catch { return reply({ error: 'reminders-unavailable' }, 503); }
}
