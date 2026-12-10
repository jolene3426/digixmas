import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { hasActivePaidOrder } from './polar-store';
import type { SubmissionDatabase } from './submission-store';

/**
 * Promo tokens are 256 random bits, base32url encoded. Only the sha256 hex of
 * the decoded 32 bytes is stored. The decode step is strict so a malformed
 * token can never hash to something that happens to collide with a real one.
 */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_TOKEN_LENGTH = 64;

export function makePromoToken(): string {
  return randomBytes(32).toString('base64url');
}

export function promoTokenHash(token: unknown): string | null {
  if (typeof token !== 'string' || token.length !== 43 || !TOKEN_PATTERN.test(token)) return null;
  const buffer = Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (buffer.length !== 32) return null;
  if (buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== token) return null;
  return createHash('sha256').update(buffer).digest('hex');
}

export type PromoRedemption =
  | { outcome: 'invalid' | 'expired' | 'already-claimed' }
  | { outcome: 'claimed'; bonusCalendars: number };

/** Every attempt — including failures — is recorded, so abuse is auditable. */
async function record(
  db: SubmissionDatabase,
  input: { outcome: string; email: string; now: Date; promoId: number | null; bonus: number },
): Promise<PromoRedemption> {
  // An unknown token has no row to attach the audit entry to, so those
  // attempts are only counted, never logged against another code.
  if (input.promoId !== null) {
    await db.query(
      'INSERT INTO digixmas.promo_redemptions (promo_code_id, email, outcome, bonus_calendars) VALUES ($1,$2,$3,$4)',
      [input.promoId, input.email, input.outcome, input.bonus],
    );
  }
  return input.outcome === 'claimed'
    ? { outcome: 'claimed', bonusCalendars: input.bonus }
    : { outcome: input.outcome as Exclude<PromoRedemption['outcome'], 'claimed'> };
}

export async function redeemPromoCode(db: SubmissionDatabase, email: string, token: unknown, now: Date): Promise<PromoRedemption> {
  if (!email || typeof email !== 'string' || email.length > MAX_TOKEN_LENGTH * 4) return { outcome: 'invalid' };
  if (Number.isNaN(now.getTime())) throw new RangeError('invalid time');
  const hash = promoTokenHash(token);
  if (!hash) return record(db, { outcome: 'invalid', email, now, promoId: null, bonus: 0 });

  const [row] = await db.query('SELECT id, bonus_calendars, expires_at, claimed_by_email FROM digixmas.promo_codes WHERE token_hash=$1', [hash]);
  // A missing row is indistinguishable from a wrong token on purpose.
  // Neon returns bigint columns as strings, PGlite as numbers -- accept both.
  const promoId = Number(row?.id);
  if (!row || !Number.isFinite(promoId) || !Number.isInteger(promoId)) {
    return record(db, { outcome: 'invalid', email, now, promoId: null, bonus: 0 });
  }
  if (row.claimed_by_email !== null && row.claimed_by_email !== undefined) {
    return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
  }
  if (new Date(String(row.expires_at)).getTime() <= now.getTime()) return record(db, { outcome: 'expired', email, now, promoId, bonus: 0 });

  // The unique index on lower(claimed_by_email) is the real guard: one bonus
  // per account, ever. Check it first so the caller gets a clean answer
  // instead of a constraint violation.
  const [owned] = await db.query('SELECT 1 AS taken FROM digixmas.promo_codes WHERE lower(claimed_by_email)=lower($1) LIMIT 1', [email]);
  if (owned) return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });

  // One statement, so the claim, the audit row and the credit commit together
  // or not at all. The CTE only credits when the conditional UPDATE actually
  // flipped the row; if the credit insert fails, the claim rolls back with it
  // and the link is never burnt without the account receiving its bonus.
  let credited: Record<string, unknown>[];
  try {
    credited = await db.query(
      `WITH claimed AS (
         UPDATE digixmas.promo_codes
            SET claimed_by_email=$1, claimed_at=$2
          WHERE id=$3 AND claimed_by_email IS NULL AND claimed_at IS NULL AND expires_at > $2
        RETURNING id, bonus_calendars
       ), redemption AS (
         INSERT INTO digixmas.promo_redemptions (promo_code_id, email, outcome, bonus_calendars)
         SELECT id, $1, 'claimed', bonus_calendars FROM claimed
        RETURNING id, promo_code_id
       )
       INSERT INTO digixmas.account_quotas (email, source, bonus_calendars, promo_redemption_id)
       SELECT $1, 'promo', c.bonus_calendars, r.id FROM claimed c JOIN redemption r ON r.promo_code_id = c.id
       RETURNING bonus_calendars`,
      [email, now.toISOString(), promoId],
    );
  } catch (error) {
    if (error instanceof Error && /promo_codes_one_claim_per_account|duplicate key/.test(error.message)) {
      // Lost the race against the same account on another token.
      return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
    }
    throw error;
  }

  if (credited.length !== 1) {
    const [after] = await db.query('SELECT claimed_by_email FROM digixmas.promo_codes WHERE id=$1', [promoId]);
    if (after?.claimed_by_email) return record(db, { outcome: 'already-claimed', email, now, promoId, bonus: 0 });
    return record(db, { outcome: 'expired', email, now, promoId, bonus: 0 });
  }

  return { outcome: 'claimed', bonusCalendars: Number(credited[0].bonus_calendars) };
}

/**
 * What a visitor may be told about a link, and nothing more: never who holds
 * it. `claimed-by-you` is only computed when the caller passes a session
 * email, and the comparison stays in SQL against the stored hash.
 */
export type PromoStatus = { state: 'valid' | 'expired' | 'claimed' | 'claimed-by-you' | 'invalid' | 'unavailable'; bonusCalendars: number | null };

export async function readPromoStatus(db: SubmissionDatabase, token: unknown, email: string | null, now: Date): Promise<PromoStatus> {
  if (Number.isNaN(now.getTime())) throw new RangeError('invalid time');
  const hash = promoTokenHash(token);
  if (!hash) return { state: 'invalid', bonusCalendars: null };
  const [row] = await db.query(
    `SELECT bonus_calendars, expires_at, claimed_by_email,
            (claimed_by_email IS NOT NULL AND lower(claimed_by_email) = lower($2::text)) AS mine
       FROM digixmas.promo_codes WHERE token_hash=$1`,
    [hash, email],
  );
  if (!row) return { state: 'invalid', bonusCalendars: null };
  const bonus = Number(row.bonus_calendars);
  if (row.claimed_by_email !== null && row.claimed_by_email !== undefined) {
    return { state: row.mine === true ? 'claimed-by-you' : 'claimed', bonusCalendars: bonus };
  }
  if (new Date(String(row.expires_at)).getTime() <= now.getTime()) return { state: 'expired', bonusCalendars: bonus };
  return { state: 'valid', bonusCalendars: bonus };
}

/**
 * 0 rows from the claim CTE means one of several reasons; look again to say
 * which. Used by the API so the UI can explain a refusal, and by tests.
 */
export async function diagnoseClaimFailure(db: SubmissionDatabase, token: unknown, email: string, now: Date): Promise<'invalid' | 'expired' | 'claimed' | 'account-already-used' | 'claimed-by-you'> {
  const hash = promoTokenHash(token);
  if (!hash) return 'invalid';
  const [row] = await db.query('SELECT expires_at, claimed_by_email FROM digixmas.promo_codes WHERE token_hash=$1', [hash]);
  if (!row) return 'invalid';
  if (row.claimed_by_email !== null && row.claimed_by_email !== undefined) {
    return lowerEquals(row.claimed_by_email, email) ? 'claimed-by-you' : 'claimed';
  }
  const [owned] = await db.query('SELECT 1 AS taken FROM digixmas.promo_codes WHERE lower(claimed_by_email)=lower($1) LIMIT 1', [email]);
  if (owned) return 'account-already-used';
  if (new Date(String(row.expires_at)).getTime() <= now.getTime()) return 'expired';
  return 'invalid';
}

function lowerEquals(a: unknown, b: string): boolean {
  return String(a).trim().toLowerCase() === b.trim().toLowerCase();
}

export type Quota = { limit: number | null; used: number; bonus: number; remaining: number | null; isAdmin: boolean; exempt: boolean };
export const DEFAULT_CALENDAR_LIMIT = 1;

/** Accounts listed in QUOTA_EXEMPT_EMAILS get unlimited calendars. */
export function isQuotaExempt(env: Record<string, string | undefined>, email: string): boolean {
  const list = String(env.QUOTA_EXEMPT_EMAILS ?? '').toLowerCase().split(',').map(v => v.trim()).filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

export function adminEmails(env: Record<string, string | undefined>): Set<string> {
  return new Set(String(env.ADMIN_EMAILS ?? '').toLowerCase().split(',').map(value => value.trim()).filter(Boolean));
}

/** Bonus credits are summed, never decremented; `used` comes from real sent calendars. */
export async function readQuota(db: SubmissionDatabase, email: string, baseLimit = DEFAULT_CALENDAR_LIMIT): Promise<Quota> {
  const exempt = isQuotaExempt(process.env, email);
  const [counts, paid] = await Promise.all([
    db.query("SELECT (SELECT COALESCE(sum(bonus_calendars),0)::int FROM digixmas.account_quotas WHERE lower(email)=lower($1) AND source IN ('promo','admin')) AS bonus, (SELECT count(*)::int FROM digixmas.gifts WHERE lower(sender_email)=lower($1) AND completed_at IS NOT NULL) AS used", [email]),
    exempt ? Promise.resolve(false) : hasActivePaidOrder(db, email),
  ]);
  const bonus = Number(counts[0]?.bonus ?? 0);
  const used = Number(counts[0]?.used ?? 0);
  // Exempt accounts are never limited: report no ceiling and no remainder
  // rather than numbers the UI would draw as an exhausted allowance.
  if (exempt) return { limit: null, used, bonus, remaining: null, isAdmin: false, exempt: true };
  // 付過錢的帳號一樣無上限：否則 /api/account/quota 會對已付款帳號
  // 繼續回報 remaining 0，工作台看起來永遠是額度用完。
  if (paid) return { limit: null, used, bonus, remaining: null, isAdmin: false, exempt: false };
  const limit = Math.max(0, Math.floor(baseLimit)) + bonus;
  return { limit, used, bonus, remaining: Math.max(0, limit - used), isAdmin: false, exempt: false };
}

/**
 * 免費／親友額度的總和（免費 1 + promo/admin bonus），不含付款。
 *
 * readQuota 對已付款帳號回 limit: null（無上限），但「這份日曆是不是
 * 用付費額度送的」需要知道不靠付款能送幾份，所以這裡另外算一次。
 * 付費綁定（paidUnlockBindStatement）與 finalize route 用這個數字。
 */
export async function readNonPaidQuotaLimit(db: SubmissionDatabase, email: string, planLimit = DEFAULT_CALENDAR_LIMIT): Promise<number> {
  const [bonusRow] = await db.query("SELECT COALESCE(sum(bonus_calendars),0)::int AS bonus FROM digixmas.account_quotas WHERE lower(email)=lower($1) AND source IN ('promo','admin')", [email]);
  return Math.max(0, Math.floor(planLimit)) + Number(bonusRow?.bonus ?? 0);
}

/**
 * Total allowance for quota enforcement: plan limit plus promo/admin credit.
 *
 * Callers must pass this total as `baseLimit` to registerSubmission /
 * finalizeSubmission, whose checks treat it as the already-inclusive ceiling.
 * Never round-trip it back through readQuota -- doing so double-counted the
 * bonus and let a claimed account send one calendar past its allowance.
 */
export async function readQuotaLimit(db: SubmissionDatabase, email: string, planLimit = DEFAULT_CALENDAR_LIMIT): Promise<number> {
  const { limit } = await readQuota(db, email, planLimit);
  return limit ?? Number.POSITIVE_INFINITY;
}

/** Exempt accounts are unlimited; callers only ask for "is there any left". */
export async function readQuotaRemaining(db: SubmissionDatabase, email: string, baseLimit = DEFAULT_CALENDAR_LIMIT): Promise<number> {
  const { remaining } = await readQuota(db, email, baseLimit);
  return remaining ?? Number.POSITIVE_INFINITY;
}
