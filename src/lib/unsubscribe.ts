import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isGiftCode } from './gift-code';
import type { SubmissionDatabase } from './submission-store';

/**
 * consent_at 在 Postgres 是微秒精度（…123456），退訂時會拿它去比對 consent_at=$2::timestamptz。
 * new Date().toISOString() 只留毫秒，會把 .123456 變成 .123，導致比對永遠不中、退訂失效。
 * 這裡只做「等值不變」的正規化：能保留六位就保留，絕不降低精度。
 */
function normalizeConsentAt(value: string): string {
  const text = value.trim();
  // Postgres 的 ::text 是「2026-12-18 10:00:00.123456+00」（時區也可能只寫 +00，沒有分鐘），
  // ISO 是「2026-12-18T10:00:00.123456Z」。兩種都要能取出小數位，否則微秒會被截掉。
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?\s*(Z|z|[+-]\d{2}(?::?\d{2})?)?$/.exec(text);
  if (!match) return new Date(text).toISOString();
  const [, datePart, timePart, fraction, zone = 'Z'] = match;
  const rawZone = zone.toUpperCase();
  let tail = 'Z';
  if (rawZone !== 'Z') {
    const sign = rawZone.startsWith('-') ? '-' : '+';
    const digits = rawZone.slice(1).replace(':', '');
    tail = `${sign}${digits.slice(0, 2)}:${(digits.slice(2) || '00').padEnd(2, '0')}`;
  }
  const base = new Date(`${datePart}T${timePart}${tail}`);
  if (Number.isNaN(base.getTime())) return new Date(text).toISOString();
  if (!fraction) return base.toISOString();
  const utc = base.toISOString();                        // 借 Date 換算到 UTC，秒以前都正確
  return `${utc.slice(0, 19)}.${fraction.slice(0, 6).padEnd(6, '0')}Z`;
}

export function makeUnsubscribeToken(code: string, consentAt: string | null, secret: string): string {
  if (!isGiftCode(code) || !secret || (consentAt !== null && Number.isNaN(Date.parse(consentAt)))) throw new Error('Invalid unsubscribe token input');
  const payload = Buffer.from(JSON.stringify({ code, consentAt: consentAt === null ? null : normalizeConsentAt(consentAt) })).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}

export async function unsubscribe(db: SubmissionDatabase, token: string, secret: string): Promise<boolean> {
  if (!secret || token.length > 512) return false;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return false;
  let value: { code?: unknown; consentAt?: unknown };
  try { value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return false; }
  if (!value || typeof value.code !== 'string' || !isGiftCode(value.code)) return false;
  if (value.consentAt === null) {
    const rows = await db.query('UPDATE digixmas.gifts SET sender_reminders_enabled=false WHERE gift_code=$1 AND sender_reminders_enabled=true RETURNING gift_code', [value.code]);
    return rows.length === 1;
  }
  if (typeof value.consentAt !== 'string' || Number.isNaN(Date.parse(value.consentAt))) return false;
  const rows = await db.query('UPDATE digixmas.recipient_settings SET email_consent=false,revoked_at=now(),updated_at=now() WHERE gift_code=$1 AND email_consent=true AND consent_at=$2::timestamptz RETURNING gift_code', [value.code, value.consentAt]);
  return rows.length === 1;
}
