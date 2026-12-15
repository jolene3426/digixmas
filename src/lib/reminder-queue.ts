import 'server-only';
import { FIXED_START, localDay, giftNumber } from './countdown';
import { recipientReminder, senderReminderDue } from './reminder-rules.mjs';
import { isGiftCode } from './gift-code';
import type { SubmissionDatabase } from './submission-store';

/** Queue only approved timing decisions; actual email delivery remains disabled. */
export async function queueDueReminders(db: SubmissionDatabase, code: string, now: Date): Promise<number> {
  if (!isGiftCode(code) || Number.isNaN(now.getTime())) return 0;
  const [gift] = await db.query("SELECT g.sender_timezone,g.sender_reminders_enabled,g.recipient_email,g.completed_at,g.sender_language,s.timezone,s.email_consent,s.language,to_jsonb(s)->>'start_date' AS start_date,(to_jsonb(g)->>'allow_early_start')::boolean AS flexible FROM digixmas.gifts g LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE g.gift_code=$1", [code]);
  if (!gift || !gift.completed_at) return 0;
  const previous = await db.query("SELECT kind,day,status FROM digixmas.reminder_outbox WHERE gift_code=$1", [code]);
  const active = previous.filter(row => row.status !== 'cancelled');
  const opens = await db.query("SELECT day FROM digixmas.opens WHERE gift_code=$1 AND opened_date IS NOT NULL", [code]);
  const entries: { kind: string; day: number; openDay: number }[] = [];
  if (gift.sender_reminders_enabled === true && senderReminderDue({ now, bound: Boolean(gift.recipient_email), sent: active.some(row => row.kind === 'sender_unbound') })) entries.push({ kind: 'sender_unbound', day: 0, openDay: 0 });
  if (gift.recipient_email) {
    const start = typeof gift.start_date === 'string' ? gift.start_date : FIXED_START;
    const zone = (gift.flexible ?? (start !== FIXED_START)) && typeof gift.timezone === 'string' ? gift.timezone : 'Asia/Taipei';
    const day = giftNumber(start, localDay(now, zone));
    const kind = recipientReminder({ now, index: day, consent: gift.email_consent === true, openedDays: opens.map(row => Number(row.day) + 18), startSent: active.some(row => row.kind === 'start'), finalSent: active.some(row => row.kind === 'final'), catchupCount: active.filter(row => row.kind === 'catchup').length });
    if (kind) entries.push({ kind, day, openDay: kind === 'catchup' ? day - 1 : day });
  }
  let queued = 0;
  for (const entry of entries) {
    const results = await db.transaction(tx => [
      tx.query('SELECT gift_code FROM digixmas.gifts WHERE gift_code=$1 FOR UPDATE', [code]),
      tx.query("INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status,language) SELECT g.gift_code,$2,$3,'queued',COALESCE(CASE WHEN $2='sender_unbound' THEN g.sender_language ELSE s.language END,'zh') FROM digixmas.gifts g LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE g.gift_code=$1 AND g.completed_at IS NOT NULL AND (($2='sender_unbound' AND g.recipient_email IS NULL AND g.sender_reminders_enabled=true) OR ($2<>'sender_unbound' AND g.recipient_email IS NOT NULL AND s.email_consent=true AND NOT EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code AND o.day=$4 AND o.opened_date IS NOT NULL) AND ($2<>'catchup' OR (SELECT count(*) FROM digixmas.reminder_outbox r WHERE r.gift_code=g.gift_code AND r.kind='catchup' AND r.status<>'cancelled') < 2))) ON CONFLICT (gift_code,kind,day) DO UPDATE SET status='queued',updated_at=now() WHERE digixmas.reminder_outbox.status='cancelled' AND excluded.kind <> 'sender_unbound' AND EXISTS (SELECT 1 FROM digixmas.recipient_settings s2 WHERE s2.gift_code=excluded.gift_code AND s2.email_consent=true AND s2.consent_at >= digixmas.reminder_outbox.updated_at) RETURNING gift_code", [code, entry.kind, entry.day, entry.openDay]),
    ]);
    if (Array.isArray(results) && Array.isArray(results[1])) queued += results[1].length;
  }
  return queued;
}
