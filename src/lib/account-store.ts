import 'server-only';
import { isValidTimeZone } from './progress';
import type { SubmissionDatabase } from './submission-store';
import { displayName } from './display-name';

const databasesWithUnlocks = new WeakSet<SubmissionDatabase>();

export async function getProfile(db: SubmissionDatabase, email: string): Promise<string | null> {
  const [row] = await db.query('SELECT name FROM digixmas.account_profiles WHERE email=$1', [email]);
  return displayName(row?.name);
}

/** Keep the chosen name; use Google only to fill a missing or email-valued profile. */
export async function ensureProfile(db: SubmissionDatabase, email: string, googleName: unknown): Promise<string | null> {
  const existing = await getProfile(db, email);
  if (existing) return existing;
  const name = displayName(googleName);
  return name ? saveProfile(db, email, name) : null;
}

export async function saveProfile(db: SubmissionDatabase, email: string, name: string): Promise<string> {
  const [profile] = await db.query(
    'INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,$2) ON CONFLICT (email) DO UPDATE SET name=EXCLUDED.name RETURNING name',
    [email, name],
  );
  if (typeof profile?.name !== 'string') throw new Error('profile not saved');
  return profile.name;
}

export async function dashboard(db: SubmissionDatabase, email: string, timezone: string, now: Date) {
  if (!isValidTimeZone(timezone) || Number.isNaN(now.getTime())) throw new RangeError('invalid timezone or time');

  let hasUnlocks = databasesWithUnlocks.has(db);
  if (!hasUnlocks) {
    const [table] = await db.query("SELECT to_regclass('digixmas.calendar_unlocks') IS NOT NULL AS present");
    hasUnlocks = table?.present === true;
    if (hasUnlocks) databasesWithUnlocks.add(db);
  }
  const [sent, received] = await Promise.all([
    db.query(`SELECT g.gift_code,g.recipient_name, ${hasUnlocks ? "EXISTS (SELECT 1 FROM digixmas.calendar_unlocks u WHERE u.gift_code=g.gift_code AND lower(u.account_email)=lower($1) AND u.enabled=false AND u.disabled_reason='refunded')" : 'false'} AS refunded FROM digixmas.gifts g WHERE g.sender_email=$1 AND g.completed_at IS NOT NULL ORDER BY g.created_at DESC,g.gift_code DESC`, [email]),
    db.query(`SELECT g.gift_code, g.recipient_name, g.sender_name, p.name AS profile_name,
      slot.day BETWEEN 1 AND 7 AS active,
      EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code
        AND o.day=slot.day AND o.opened_date IS NOT NULL) AS opened
      FROM digixmas.gifts g
      LEFT JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code
      LEFT JOIN digixmas.account_profiles p ON p.email=g.sender_email
      CROSS JOIN LATERAL (SELECT 1 + (($2::timestamptz AT TIME ZONE COALESCE(s.timezone,$3))::date
        - COALESCE((to_jsonb(s)->>'start_date')::date, DATE '2026-12-19')) AS day) slot
      WHERE g.recipient_email=$1 AND g.completed_at IS NOT NULL
      ORDER BY g.created_at DESC,g.gift_code DESC`, [email, now.toISOString(), timezone]),
  ]);
  return {
    sent: sent.map(row => {
      const refunded = row.refunded === true;
      return {
        id: row.gift_code,
        status: 'shared',
        recipientName: row.recipient_name ?? '',
        shareKey: row.gift_code,
        refunded,
        deactivated: refunded,
      };
    }),
    received: received.map(row => ({ id: row.gift_code, recipientName: row.recipient_name ?? '', senderName: displayName(row.sender_name, row.profile_name), todayUnopened: row.active === true && row.opened !== true })),
  };
}
