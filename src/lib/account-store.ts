import 'server-only';
import { isValidTimeZone } from './progress';
import { readQuota } from './promo-store';
import type { SubmissionDatabase } from './submission-store';

export async function getProfile(db: SubmissionDatabase, email: string): Promise<string | null> {
  const [row] = await db.query('SELECT name FROM digixmas.account_profiles WHERE email=$1', [email]);
  return typeof row?.name === 'string' ? row.name : null;
}

export async function saveProfile(db: SubmissionDatabase, email: string, name: string): Promise<string> {
  await db.query(
    'INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,$2) ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name',
    [email, name],
  );
  const profile = await getProfile(db, email);
  if (profile === null) throw new Error('profile not saved');
  return profile;
}

export async function dashboard(db: SubmissionDatabase, email: string, timezone: string, now: Date) {
  if (!isValidTimeZone(timezone) || Number.isNaN(now.getTime())) throw new RangeError('invalid timezone or time');
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const day = /^2026-12-(19|2[0-5])$/.test(date) ? Number(date.slice(-2)) - 18 : null;
  const sent = await db.query('SELECT gift_code,recipient_name FROM digixmas.gifts WHERE sender_email=$1 AND completed_at IS NOT NULL ORDER BY created_at DESC,gift_code DESC', [email]);
  const received = await db.query('SELECT g.gift_code,g.recipient_name,COALESCE(NULLIF(g.sender_name, \'\'), p.name) AS sender_name, EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code AND o.day=$2 AND o.opened_date IS NOT NULL) AS opened FROM digixmas.gifts g LEFT JOIN digixmas.account_profiles p ON p.email=g.sender_email WHERE g.recipient_email=$1 AND g.completed_at IS NOT NULL ORDER BY g.created_at DESC,g.gift_code DESC', [email, day]);
  // Per-calendar refund state for the workshop cards. Free/promo calendars
  // have no calendar_unlocks row and stay normal; only a refund-disabled
  // paid calendar is marked. Guard the table so older databases without
  // migration 024 still load the dashboard.
  const [unlockTable] = await db.query("SELECT to_regclass('digixmas.calendar_unlocks') IS NOT NULL AS present");
  const refundedCodes = new Set<string>(
    unlockTable?.present
      ? (await db.query(
        "SELECT gift_code FROM digixmas.calendar_unlocks WHERE lower(account_email)=lower($1) AND enabled=false AND disabled_reason='refunded'",
        [email],
      )).map(row => String(row.gift_code))
      : [],
  );
  // Same source as /api/account/quota (readQuota), so the two can never
  // disagree; the studio counter still reads that endpoint, this field is
  // for callers that already fetch the dashboard.
  const entitlement = await readQuota(db, email);
  return {
    entitlement,
    sent: sent.map(row => {
      const refunded = refundedCodes.has(String(row.gift_code));
      return {
        id: row.gift_code,
        status: 'shared',
        recipientName: row.recipient_name ?? '',
        shareKey: row.gift_code,
        refunded,
        deactivated: refunded,
      };
    }),
    received: received.map(row => ({ id: row.gift_code, recipientName: row.recipient_name ?? '', senderName: row.sender_name ?? null, todayUnopened: day !== null && row.opened !== true })),
  };
}
