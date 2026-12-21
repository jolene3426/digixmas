import 'server-only';
import { FIXED_START, giftDate } from './countdown';
import { isGiftCode } from './gift-code';
import type { SubmissionDatabase } from './submission-store';
import { MailNotAcceptedError } from './resend-provider';

type Reminder = { early?: boolean; code: string; kind: string; day: number; to: string; idempotencyKey: string; consentAt: string | null; language?: 'zh' | 'en'; recipient?: string; sender?: string; remaining?: number };
type Provider = (reminder: Reminder) => Promise<void>;

type Names = { recipient: string; sender: string; language: 'zh' | 'en' };

/**
 * consent_at 在 Postgres 是微秒精度（…123456），但 new Date().toISOString() 只保留毫秒（…123）。
 * 退訂 token 會把這個值原樣帶回去比對 consent_at=$2，精度一被截斷就永遠比不中，
 * 使用者點「取消提醒」會失敗。所以直接沿用資料庫給的原始時間字串，不重新格式化。
 */
function consentStamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/**
 * Names and language travel with every reminder so the renderer never mails an empty {recipient}.
 * The account profile name wins over the name typed at creation; both fall back to the stored columns.
 */
async function resolveNames(db: SubmissionDatabase, address: unknown, storedRecipient: unknown, storedSender: unknown, senderEmail: unknown, language: unknown): Promise<Names> {
  // The profile table is optional (older installs and the isolated test harness may not have it);
  // a missing table must fall back to the names stored on the gift, never abort the send.
  const profiles = await db.query('SELECT email,name FROM digixmas.account_profiles WHERE email=$1 OR email=$2', [String(address ?? ''), String(senderEmail ?? '')]).catch(() => []);
  const profile = (email: unknown) => profiles.find(entry => entry.email === email)?.name;
  return {
    recipient: String(profile(address) || storedRecipient || ''),
    sender: String(profile(senderEmail) || storedSender || ''),
    // Stored language is authoritative; anything else is a Chinese-first audience default.
    language: language === 'en' ? 'en' : 'zh',
  };
}

/** How many earlier boxes a catch-up reminder is still waiting for, narrowed to days that have already unlocked. */
async function unopenedCount(db: SubmissionDatabase, code: string, kind: string, day: number): Promise<number | undefined> {
  if (kind !== 'catchup') return undefined;
  const rows = await db.query('SELECT count(*)::int AS n FROM digixmas.opens WHERE gift_code=$1 AND day<=$2 AND opened_date IS NULL', [code, Math.max(1, day - 1)]);
  const count = Number(rows[0]?.n);
  return Number.isInteger(count) && count > 0 ? count : undefined;
}

/** No network call occurs unless a queued reminder is still eligible when claimed. */
export async function dispatchReminder(db: SubmissionDatabase, code: string, kind: string, day: number, now: Date, provider: Provider): Promise<'sent' | 'cancelled' | 'unknown' | 'missing'> {
  if (!isGiftCode(code) || !['recipient_confirm', 'sender_unbound', 'start', 'catchup', 'final'].includes(kind) || !Number.isInteger(day) || Number.isNaN(now.getTime())) return 'missing';
  if (kind === 'recipient_confirm') {
    if (day !== 0) return 'missing';
    const claimed = await db.query("UPDATE digixmas.reminder_outbox r SET status='sending',updated_at=now() FROM digixmas.gifts g JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE r.gift_code=$1 AND r.kind='recipient_confirm' AND r.day=0 AND r.status='queued' AND g.gift_code=r.gift_code AND g.completed_at IS NOT NULL AND g.recipient_email IS NOT NULL AND lower(g.recipient_email) NOT LIKE '%@wechat.invalid' AND s.email_consent=true AND s.consent_at IS NOT NULL AND s.timezone IS NOT NULL AND ($2::timestamptz AT TIME ZONE s.timezone)::date < date '2026-12-19' RETURNING to_jsonb(s)->>'start_date' AS start_date,(to_jsonb(g)->>'allow_early_start')::boolean AS flexible,g.recipient_email AS address,s.consent_at::text AS consent_at,r.language,g.recipient_name,g.sender_name,g.sender_email", [code, now.toISOString()]);
    if (!claimed.length) return 'missing';
    const row = claimed[0];
    try {
      const names = await resolveNames(db, row.address, row.recipient_name, row.sender_name, row.sender_email, row.language);
      await provider({ ...((row.flexible ?? (typeof row.start_date === 'string' && row.start_date !== FIXED_START)) ? { early: true } : {}), code, kind, day, to: String(row.address), idempotencyKey: `digixmas/${code}/${kind}/0`, consentAt: consentStamp(row.consent_at), language: names.language, recipient: names.recipient, sender: names.sender, remaining: await unopenedCount(db, code, kind, day) });
      const saved = await db.query("UPDATE digixmas.reminder_outbox SET status='sent',updated_at=now() WHERE gift_code=$1 AND kind='recipient_confirm' AND day=0 AND status='sending' RETURNING gift_code", [code]);
      return saved.length ? 'sent' : 'unknown';
    } catch (error) {
      if (error instanceof MailNotAcceptedError) {
        await db.query("UPDATE digixmas.reminder_outbox SET status='queued',updated_at=now() WHERE gift_code=$1 AND kind='recipient_confirm' AND day=0 AND status='sending'", [code]);
        return 'unknown';
      }
      await db.query("UPDATE digixmas.reminder_outbox SET status='unknown',updated_at=now() WHERE gift_code=$1 AND kind='recipient_confirm' AND day=0 AND status='sending'", [code]);
      return 'unknown';
    }
  }
  const [row] = await db.query("SELECT r.status,g.sender_timezone,s.timezone,to_jsonb(s)->>'start_date' AS start_date,(to_jsonb(g)->>'allow_early_start')::boolean AS flexible FROM digixmas.reminder_outbox r JOIN digixmas.gifts g ON g.gift_code=r.gift_code LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE r.gift_code=$1 AND r.kind=$2 AND r.day=$3", [code, kind, day]);
  if (!row || row.status !== 'queued') return 'missing';
  const start = typeof row.start_date === 'string' ? row.start_date : FIXED_START;
  const early = kind !== 'sender_unbound' && Boolean(row.flexible ?? (start !== FIXED_START));
  const zone = early && typeof row.timezone === 'string' ? row.timezone : 'Asia/Taipei';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const expectedDate = kind === 'sender_unbound' ? '2026-12-21' : giftDate(start, day);
  if (kind !== 'sender_done' && date !== expectedDate) {
    await db.query("UPDATE digixmas.reminder_outbox SET status='cancelled',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='queued'", [code, kind, day]);
    return 'cancelled';
  }
  if (kind !== 'sender_done') {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const hour = Number(parts.find(part => part.type === 'hour')?.value);
    const minute = Number(parts.find(part => part.type === 'minute')?.value);
    if (hour * 60 + minute < 18 * 60 + 30) return 'missing';
  }
  const openDay = kind === 'catchup' ? day - 1 : day;
  const claimed = await db.query("UPDATE digixmas.reminder_outbox r SET status='sending',updated_at=now() FROM digixmas.gifts g LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code WHERE r.gift_code=$1 AND r.kind=$2 AND r.day=$3 AND r.status='queued' AND g.gift_code=r.gift_code AND g.completed_at IS NOT NULL AND (($2='sender_unbound' AND g.recipient_email IS NULL AND lower(g.sender_email) NOT LIKE '%@wechat.invalid' AND g.sender_reminders_enabled=true) OR ($2<>'sender_unbound' AND g.recipient_email IS NOT NULL AND lower(g.recipient_email) NOT LIKE '%@wechat.invalid' AND s.email_consent=true AND s.consent_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code AND o.day=$4 AND o.opened_date IS NOT NULL))) RETURNING CASE WHEN r.kind='sender_unbound' THEN g.sender_email ELSE g.recipient_email END AS address, s.consent_at::text AS consent_at, r.language, g.recipient_name, g.sender_name, g.sender_email", [code, kind, day, openDay]);
  if (!claimed.length || typeof claimed[0].address !== 'string') {
    const cancelled = await db.query("UPDATE digixmas.reminder_outbox SET status='cancelled',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='queued' RETURNING gift_code", [code, kind, day]);
    return cancelled.length ? 'cancelled' : 'missing';
  }
  try {
    const row = claimed[0];
    const unbound = kind === 'sender_unbound';
    // sender_unbound is read by the sender, so its language follows the sender; every other kind follows the recipient.
    const names = await resolveNames(db, unbound ? null : row.address, row.recipient_name, row.sender_name, unbound ? row.address : row.sender_email, row.language);
    await provider({ ...(early ? { early: true } : {}), code, kind, day, to: String(row.address), idempotencyKey: `digixmas/${code}/${kind}/${day}`, consentAt: kind === 'sender_unbound' || kind === 'sender_done' || !row.consent_at ? null : consentStamp(row.consent_at), language: names.language, recipient: names.recipient, sender: names.sender, remaining: await unopenedCount(db, code, kind, day) });
    const saved = await db.query("UPDATE digixmas.reminder_outbox SET status='sent',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='sending' RETURNING gift_code", [code, kind, day]);
    return saved.length ? 'sent' : 'unknown';
  } catch (error) {
    if (process.env.REMINDER_DISPATCH_DEBUG) console.error('[reminder-dispatch]', kind, error);
    await db.query("UPDATE digixmas.reminder_outbox SET status='unknown',updated_at=now() WHERE gift_code=$1 AND kind=$2 AND day=$3 AND status='sending'", [code, kind, day]);
    return 'unknown';
  }
}
