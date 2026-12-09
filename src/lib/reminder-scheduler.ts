import 'server-only';
import { randomUUID } from 'node:crypto';
import { runReminderBatch, type ReminderProvider } from './reminder-runner';
import type { SubmissionDatabase } from './submission-store';

/** Resume after an interrupted bounded scan; stale leases expire after 90 seconds. */
export async function runReminderScheduler(db: SubmissionDatabase, provider: ReminderProvider, budgetMs = 20_000) {
  if (!Number.isFinite(budgetMs) || budgetMs < 1 || budgetMs > 20_000) throw new Error('invalid budget');
  const token = randomUUID();
  await db.query('INSERT INTO digixmas.reminder_scheduler_checkpoint (singleton) VALUES (true) ON CONFLICT DO NOTHING');
  const [lease] = await db.query("UPDATE digixmas.reminder_scheduler_checkpoint SET lease_token=$1,lease_until=now()+interval '90 seconds',updated_at=now() WHERE singleton=true AND (lease_until IS NULL OR lease_until < now()) RETURNING cursor", [token]);
  if (!lease) return { status: 'busy' as const, processed: 0 };
  let cursor = typeof lease.cursor === 'string' ? lease.cursor : null;
  let processed = 0, sent = 0, unknown = 0;
  const deadline = performance.now() + budgetMs;
  try {
    do {
      const page = await runReminderBatch(db, provider, new Date(), cursor, 1);
      sent += page.sent; unknown += page.unknown; processed++;
      const saved = await db.query("UPDATE digixmas.reminder_scheduler_checkpoint SET cursor=$2,lease_until=now()+interval '90 seconds',updated_at=now() WHERE singleton=true AND lease_token=$1 RETURNING singleton", [token, page.nextCursor]);
      if (!saved.length) throw new Error('scheduler lease lost');
      cursor = page.nextCursor;
      if (cursor === null) return { status: 'complete' as const, processed, sent, unknown };
    } while (performance.now() < deadline);
    return { status: 'continuation-required' as const, processed, sent, unknown };
  } finally {
    await db.query('UPDATE digixmas.reminder_scheduler_checkpoint SET lease_token=NULL,lease_until=NULL,updated_at=now() WHERE singleton=true AND lease_token=$1', [token]);
  }
}
