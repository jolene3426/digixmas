import { isGiftCode } from './gift-code';
import { isValidTimeZone } from './progress';
import type { SubmissionDatabase } from './submission-store';

type Reminder = { code: string; kind: string; day: number; to: string; idempotencyKey: string; consentAt: string | null };
type Provider = (reminder: Reminder) => Promise<void>;

/** No network call occurs unless a queued reminder is still eligible when claimed. */
export async function dispatchReminder(db: SubmissionDatabase, code: string, kind: string, day: number, now: Date, provider: Provider): Promise<'sent' | 'cancelled' | 'unknown' | 'missing'> {
  if (!isGiftCode(code) || !['sender_done', 'sender_unbound', 'start', 'catchup', 'final'].includes(kind) || !Number.isInteger(day) || Number.isNaN(now.getTime())) return 'missing';
  const [row] = await db.query("SELECT r.status,g.sender_timezone,s.timezone FROM digixmas.reminder_outbox r JOIN digixmas.gifts g ON g.gift_code=r.gift_code LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE r.gift_code=$1 AND r.kind=$2 AND r.day=$3", [code, kind, day]);
  if (!row || row.status !== 'queued') return 'missing';
  const zone = kind === 'sender_unbound' || kind === 'sender_done' ? row.sender_timezone : row.timezone;
  let date = '';
  if (typeof zone === 'string' && isValidTimeZone(zone)) date = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const expectedDate = kind === 'sender_unbound' ? '2026-12-21' : `2026-12-${18 + day}`;
  if (kind !== 'sender_done' && date !== expectedDate) {
    await db.query("UPDATE digixmas.reminder_outbox SET status='cancelled',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='queued'", [code, kind, day]);
    return 'cancelled';
  }
  if (kind !== 'sender_done') {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone as string, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const hour = Number(parts.find(part => part.type === 'hour')?.value);
    const minute = Number(parts.find(part => part.type === 'minute')?.value);
    if (hour * 60 + minute < (kind === 'sender_unbound' ? 18 * 60 + 30 : 17 * 60 + 30)) return 'missing';
  }
  const openDay = kind === 'catchup' ? day - 1 : day;
  const claimed = await db.query("UPDATE digixmas.reminder_outbox r SET status='sending',updated_at=now() FROM digixmas.gifts g LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE r.gift_code=$1 AND r.kind=$2 AND r.day=$3 AND r.status='queued' AND g.gift_code=r.gift_code AND g.completed_at IS NOT NULL AND (($2='sender_done') OR ($2='sender_unbound' AND g.recipient_email IS NULL AND g.sender_reminders_enabled=true AND g.sender_timezone=$5) OR ($2 NOT IN ('sender_done','sender_unbound') AND g.recipient_email IS NOT NULL AND s.email_consent=true AND s.consent_at IS NOT NULL AND s.timezone=$5 AND NOT EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code AND o.day=$4 AND o.opened_date IS NOT NULL))) RETURNING CASE WHEN r.kind IN ('sender_done','sender_unbound') THEN g.sender_email ELSE g.recipient_email END AS address, s.consent_at", [code, kind, day, openDay, zone]);
  if (!claimed.length || typeof claimed[0].address !== 'string') {
    const cancelled = await db.query("UPDATE digixmas.reminder_outbox SET status='cancelled',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='queued' RETURNING gift_code", [code, kind, day]);
    return cancelled.length ? 'cancelled' : 'missing';
  }
  try {
    await provider({ code, kind, day, to: claimed[0].address, idempotencyKey: `digixmas/${code}/${kind}/${day}`, consentAt: kind === 'sender_unbound' || kind === 'sender_done' ? null : new Date(String(claimed[0].consent_at)).toISOString() });
    const saved = await db.query("UPDATE digixmas.reminder_outbox SET status='sent',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='sending' RETURNING gift_code", [code, kind, day]);
    return saved.length ? 'sent' : 'unknown';
  } catch {
    await db.query("UPDATE digixmas.reminder_outbox SET status='unknown',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='sending'", [code, kind, day]);
    return 'unknown';
  }
}
