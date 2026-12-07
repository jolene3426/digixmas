import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isGiftCode } from './gift-code';
import type { SubmissionDatabase } from './submission-store';

export function makeUnsubscribeToken(code: string, consentAt: string | null, secret: string): string {
  if (!isGiftCode(code) || !secret || (consentAt !== null && Number.isNaN(Date.parse(consentAt)))) throw new Error('Invalid unsubscribe token input');
  const payload = Buffer.from(JSON.stringify({ code, consentAt: consentAt === null ? null : new Date(consentAt).toISOString() })).toString('base64url');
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
