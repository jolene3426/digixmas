import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import type { SubmissionDatabase } from './submission-store';

/**
 * Promo tokens are 256 random bits, base32url encoded. Only the sha256 hex of
 * the decoded 32 bytes is stored. The decode step is strict so a malformed
 * token can never hash to something that happens to collide with a real one.
 */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DEFAULT_BONUS = 2;
const MAX_TOKEN_LENGTH = 64;

export function makePromoToken(): string {
  return randomBytes(32).toString('base64url');
}

export function promoTokenHash(token: unknown): string | null {
  if (typeof token !== 'string' || token.length !== 43 || !TOKEN_PATTERN.test(token)) return null;
  const buffer = Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (buffer.length !== 32) return null;
  if (buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== token) return null;
  return createHmac('sha256', 'digixmas-promo-token').update(buffer).digest('hex');
}

export type PromoRedemption =
  | { outcome: 'invalid' | 'expired' | 'already-claimed' }
  | { outcome: 'claimed'; bonusCalendars: number };

/** Every attempt — including failures — is recorded, so abuse is auditable. */
export async function redeemPromoCode(db: SubmissionDatabase, email: string, token: unknown, now: Date): Promise<PromoRedemption> {
  if (!email || typeof email !== 'string' || email.length > MAX_TOKEN_LENGTH * 4) return { outcome: 'invalid' };
  if (Number.isNaN(now.getTime())) throw new RangeError('invalid time');
  const hash = promoTokenHash(token);
  if (!hash) return record(db, { outcome: 'invalid', email, now, promoId: null, bonus: 0 });

  const [row] = await db.query('SELECT id, bonus_calendars, expires_at, claimed_by_email FROM digixmas.promo_codes WHERE token_hash=$1', [hash]);
  // A missing row is indistinguishable from a wrong token on purpose.
  if (!row || typeof row.id !== 'number') return record(db, { outcome: 'invalid', email, now, promoId: null, bonus: 0 });

  const promoId = Number(row.id);
  const bonus = Number(row.bonus_calendars);
  if (row.claimed_by_email !== null && row.claimed_by_email !== undefined) {
    return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
  }
  if (new Date(String(row.expires_at)).getTime() <= now.getTime()) return record(db, { outcome: 'expired', email, now, promoId, bonus: 0 });

  // The unique index on lower(claimed_by_email) is the real guard: one bonus
  // per account, ever. Check it first so the caller gets a clean answer
  // instead of a constraint violation.
  const [owned] = await db.query('SELECT 1 AS taken FROM digixmas.promo_codes WHERE lower(claimed_by_email)=lower($1) LIMIT 1', [email]);
  if (owned) return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });

  // The claiming UPDATE is the single serialization point: two concurrent
  // redemptions of the same token can only produce one winner.
  let claimed: Record<string, unknown>[] = [];
  try {
    claimed = await db.query(
      'UPDATE digixmas.promo_codes SET claimed_by_email=$1, claimed_at=$2 WHERE id=$3 AND claimed_by_email IS NULL AND claimed_at IS NULL AND expires_at > $2 RETURNING id',
      [email, now.toISOString(), promoId],
    );
  } catch (error) {
    // Lost the race against the same account on another token.
    if (error instanceof Error && /promo_codes_one_claim_per_account|duplicate key/.test(error.message)) {
      return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
    }
    throw error;
  }
  if (claimed.length !== 1) {
    const [after] = await db.query('SELECT claimed_by_email FROM digixmas.promo_codes WHERE id=$1', [promoId]);
    if (after && String(after.claimed_by_email ?? '').toLowerCase() === email.toLowerCase()) {
      const prior = await db.query("SELECT bonus_calendars FROM digixmas.promo_redemptions WHERE promo_code_id=$1 AND outcome='claimed' AND lower(email)=lower($2)", [promoId, email]);
      if (prior.length === 1) return { outcome: 'claimed', bonusCalendars: Number(prior[0].bonus_calendars) };
    }
    return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
  }

  const [redemption] = await db.query(
    "INSERT INTO digixmas.promo_redemptions (promo_code_id, email, outcome, bonus_calendars) VALUES ($1,$2,'claimed',$3) RETURNING id",
    [promoId, email, bonus],
  );
  await db.query('INSERT INTO digixmas.account_quotas (email, source, bonus_calendars, promo_redemption_id) VALUES ($1,$2,$3,$4)', [email, 'promo', bonus, Number(redemption.id)]);
  return { outcome: 'claimed', bonusCalendars: bonus };
}

async function record(db: SubmissionDatabase, input: { outcome: 'invalid' | 'expired' | 'already-claimed'; email: string; now: Date; promoId: number | null; bonus: number }): Promise<PromoRedemption> {
  if (input.promoId !== null) {
    await db.query('INSERT INTO digixmas.promo_redemptions (promo_code_id, email, outcome, bonus_calendars) VALUES ($1,$2,$3,$4)', [input.promoId, input.email, input.outcome, input.bonus]);
  }
  return { outcome: input.outcome };
}

/** Admin-only token issuing. Callers must gate on ADMIN_EMAILS. */
export async function createPromoBatch(db: SubmissionDatabase, input: { batch: string; label?: string | null; count: number; createdBy: string; bonusCalendars?: number; expiresAt: Date }): Promise<{ tokens: string[]; bonusCalendars: number }> {
  if (!/^[\w .:-]{1,60}$/.test(input.batch)) throw new RangeError('invalid batch name');
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 500) throw new RangeError('count must be 1..500');
  const bonus = input.bonusCalendars ?? DEFAULT_BONUS;
  if (!Number.isInteger(bonus) || bonus < 1 || bonus > 20) throw new RangeError('bonus out of range');
  if (Number.isNaN(input.expiresAt.getTime()) || input.expiresAt.getTime() <= Date.now()) throw new RangeError('invalid expiry');
  const label = input.label == null ? null : String(input.label).slice(0, 80);
  const tokens: string[] = [];
  for (let i = 0; i < input.count; i += 1) {
    const token = makePromoToken();
    const hash = promoTokenHash(token);
    if (!hash) throw new Error('token generation failed');
    await db.query('INSERT INTO digixmas.promo_codes (token_hash, batch, label, created_by, bonus_calendars, expires_at) VALUES ($1,$2,$3,$4,$5,$6)', [hash, input.batch, label, input.createdBy, bonus, input.expiresAt.toISOString()]);
    tokens.push(token);
  }
  // Tokens are returned exactly once, here. Nothing reads them back later.
  return { tokens, bonusCalendars: bonus };
}

export type Quota = { limit: number; used: number; bonus: number; remaining: number; isAdmin: boolean };
export const DEFAULT_CALENDAR_LIMIT = 1;

export function adminEmails(env: Record<string, string | undefined>): Set<string> {
  return new Set(String(env.ADMIN_EMAILS ?? '').toLowerCase().split(',').map(value => value.trim()).filter(Boolean));
}

/** Bonus credits are summed, never decremented; `used` comes from real sent calendars. */
export async function readQuota(db: SubmissionDatabase, email: string, baseLimit = DEFAULT_CALENDAR_LIMIT): Promise<Quota> {
  const [bonusRow] = await db.query("SELECT COALESCE(sum(bonus_calendars),0)::int AS bonus FROM digixmas.account_quotas WHERE lower(email)=lower($1) AND source IN ('promo','admin')", [email]);
  const [usedRow] = await db.query('SELECT count(*)::int AS used FROM digixmas.gifts WHERE lower(sender_email)=lower($1) AND completed_at IS NOT NULL', [email]);
  const bonus = Number(bonusRow?.bonus ?? 0);
  const used = Number(usedRow?.used ?? 0);
  const limit = Math.max(0, Math.floor(baseLimit)) + bonus;
  return { limit, used, bonus, remaining: Math.max(0, limit - used), isAdmin: false };
}

export async function readQuotaRemaining(db: SubmissionDatabase, email: string, baseLimit = DEFAULT_CALENDAR_LIMIT): Promise<number> {
  return (await readQuota(db, email, baseLimit)).remaining;
}
