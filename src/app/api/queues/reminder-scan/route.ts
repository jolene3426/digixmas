import { handleCallback } from '@vercel/queue';
import { isDbConfigured, sql } from '../../../../lib/db';
import { configuredReminderProvider } from '../../../../lib/reminder-provider-config';
import { handleReminderQueue } from '../../../../lib/reminder-queue-consumer';
import type { SubmissionDatabase } from '../../../../lib/submission-store';

const callback = handleCallback(async () => {
  try {
    if (!isDbConfigured()) throw new Error('not-ready');
    const provider = configuredReminderProvider(process.env);
    if (!provider) throw new Error('not-ready');
    await handleReminderQueue(sql() as unknown as SubmissionDatabase, provider, event => console.error(event));
  } catch (error) {
    if (error instanceof Error && error.message === 'reminder-scan-incomplete') throw error;
    console.error('reminder-queue-failed');
    throw new Error('reminder-queue-failed');
  }
}, { retry: () => ({ afterSeconds: 60 }) });

export async function POST(request: Request) {
  if (process.env.REMINDER_QUEUE_ENABLED !== 'true') return new Response(null, { status: 503 });
  return callback(request);
}
