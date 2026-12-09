import 'server-only';
import { dispatchReminder } from './reminder-dispatch';
import { queueDueReminders } from './reminder-queue';
import type { SubmissionDatabase } from './submission-store';

export type ReminderProvider = Parameters<typeof dispatchReminder>[5];

/** A bounded, cursor-based pass allows a caller to continue without skipping later calendars. */
export async function runReminderBatch(db: SubmissionDatabase, provider: ReminderProvider, now: Date, cursor: string | null = null, pageSize = 100) {
  if (cursor !== null && !/^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/.test(cursor)) throw new Error('invalid cursor');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('invalid page size');
  await db.query("UPDATE digixmas.reminder_outbox SET status='unknown',updated_at=$1 WHERE status='sending' AND updated_at < $1::timestamptz - interval '15 minutes'", [now.toISOString()]);
  const gifts = await db.query("SELECT gift_code FROM digixmas.gifts WHERE completed_at IS NOT NULL AND ($1::text IS NULL OR gift_code > $1) ORDER BY gift_code LIMIT $2", [cursor, pageSize + 1]);
  const page = gifts.slice(0, pageSize);
  let queued = 0, sent = 0, unknown = 0;
  for (const gift of page) {
    if (typeof gift.gift_code !== 'string') continue;
    queued += await queueDueReminders(db, gift.gift_code, now);
    const pending = await db.query("SELECT kind,day FROM digixmas.reminder_outbox WHERE gift_code=$1 AND status='queued' AND kind<>'sender_done' ORDER BY created_at,kind,day", [gift.gift_code]);
    for (const item of pending) {
      const status = await dispatchReminder(db, gift.gift_code, String(item.kind), Number(item.day), now, provider);
      if (status === 'sent') sent++;
      if (status === 'unknown') unknown++;
    }
  }
  return { queued, sent, unknown, nextCursor: gifts.length > pageSize ? String(page[page.length - 1].gift_code) : null };
}
