import 'server-only';
import { createHmac } from "node:crypto";
import { isGiftCode } from "./gift-code";
import { validateFinalize } from "./finalize-validation";

type Row = Record<string, unknown>;
type Statement = { text: string; values: unknown[] };
export type SubmissionDatabase = {
  query(text: string, values?: unknown[]): Promise<Row[]>;
  transaction(build: (tx: { query(text: string, values?: unknown[]): unknown }) => unknown[]): Promise<unknown>;
};

/**
 * Register only an identifier; never persist unsent gift contents.
 * Returns "quota-exceeded" only for a brand-new registration -- an existing
 * one is never blocked, so retrying or reopening a calendar keeps working even
 * after the account has used up its allowance.
 */
export async function registerSubmission(
  db: SubmissionDatabase,
  owner: string,
  code: string,
  quota: { baseLimit: number; exempt: boolean } = { baseLimit: 1, exempt: false },
): Promise<boolean | "quota-exceeded"> {
  if (!isGiftCode(code)) return false;
  const existing = await db.query("SELECT gift_code FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2", [code, owner]);
  if (existing.length === 1) return true;
  if (!quota.exempt) {
    const remaining = await countRemaining(db, owner, quota.baseLimit);
    if (remaining <= 0) return "quota-exceeded";
  }
  await db.query("INSERT INTO digixmas.submissions (gift_code, sender_email, status) SELECT $1, $2, 'preparing' WHERE NOT EXISTS (SELECT 1 FROM digixmas.gifts WHERE gift_code = $1) ON CONFLICT (gift_code) DO NOTHING", [code, owner]);
  const rows = await db.query("SELECT gift_code FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2", [code, owner]);
  return rows.length === 1;
}

/** Allowance left = base limit + bonus credits - calendars already completed. */
async function countRemaining(db: SubmissionDatabase, owner: string, baseLimit: number): Promise<number> {
  // TEMPORARY COMPATIBILITY SHIM. If migration 021-023 has not been applied,
  // digixmas.account_quotas does not exist and this falls back to the plain
  // free allowance, which makes a missing migration look like normal
  // operation. Before launch 021-023 MUST be applied to every environment;
  // once they are, this check and the `bonusSql` branch below can be deleted
  // and the bonus subquery used unconditionally.
  const hasQuotaTable = await db.query("SELECT to_regclass('digixmas.account_quotas') IS NOT NULL AS present");
  const bonusSql = Array.isArray(hasQuotaTable) && hasQuotaTable[0]?.present
    ? "COALESCE((SELECT sum(bonus_calendars) FROM digixmas.account_quotas WHERE lower(email)=lower($1) AND source IN ('promo','admin')),0)"
    : '0';
  const [row] = await db.query(
    `SELECT (($2 + ${bonusSql}) - (SELECT count(*) FROM digixmas.gifts WHERE lower(sender_email)=lower($1) AND completed_at IS NOT NULL))::int AS remaining`,
    [owner, Math.max(0, Math.floor(baseLimit))],
  );
  return Number(row?.remaining ?? 0);
}

export async function readSubmission(db: SubmissionDatabase, owner: string, code: string): Promise<{ status: string; failureReason: string | null; payloadHmac: string | null; createdAt: string; updatedAt: string; expiresAt: string } | null> {
  const [row] = await db.query("SELECT status, failure_reason, payload_hmac, created_at, updated_at, expires_at FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2", [code, owner]);
  return row ? { status: String(row.status), failureReason: row.status === 'failed' ? String(row.failure_reason ?? 'submission-expired') : null, payloadHmac: typeof row.payload_hmac === "string" ? row.payload_hmac : null, createdAt: new Date(String(row.created_at)).toISOString(), updatedAt: new Date(String(row.updated_at)).toISOString(), expiresAt: new Date(String(row.expires_at)).toISOString() } : null;
}

/** Atomically close only an uncommitted submission; an in-flight finalize wins or loses the same row lock. */
export async function closeSubmission(db: SubmissionDatabase, owner: string, code: string) {
  await db.query("UPDATE digixmas.submissions SET status='failed',failure_reason='submission-closed',updated_at=now() WHERE gift_code=$1 AND sender_email=$2 AND status='preparing' AND NOT EXISTS (SELECT 1 FROM digixmas.gifts WHERE gift_code=$1)", [code, owner]);
  return readSubmission(db, owner, code);
}

export async function expireSubmission(db: SubmissionDatabase, owner: string, code: string): Promise<string | null> {
  await db.query("UPDATE digixmas.submissions SET status = 'failed', updated_at = now() WHERE gift_code = $1 AND sender_email = $2 AND status = 'preparing' AND expires_at <= now() AND NOT EXISTS (SELECT 1 FROM digixmas.gifts WHERE gift_code = $1)", [code, owner]);
  return (await readSubmission(db, owner, code))?.status ?? null;
}

export async function acknowledgeSubmission(db: SubmissionDatabase, owner: string, code: string): Promise<"ok" | "not-found" | "not-terminal"> {
  const rows = await db.query("UPDATE digixmas.submissions SET acknowledged_at = COALESCE(acknowledged_at, now()) WHERE gift_code = $1 AND sender_email = $2 AND status IN ('succeeded', 'failed') RETURNING gift_code", [code, owner]);
  if (rows.length) return "ok";
  return await readSubmission(db, owner, code) ? "not-terminal" : "not-found";
}

export type QuotaRule = { baseLimit: number; exempt: boolean };

/** One atomic transaction locks and commits the registered calendar and seven gifts. */
export async function finalizeSubmission(
  db: SubmissionDatabase,
  owner: string,
  input: unknown,
  secret: string,
  quota: { baseLimit: number; exempt: boolean } = { baseLimit: 1, exempt: false },
) {
  return finalizeCore(db, owner, input, secret, async () => quota);
}

/**
 * Same finalize, but the allowance is looked up only at the moment the merge
 * happens, when the submission row is already locked. Reading it earlier
 * (e.g. to show the studio counter) can race a promo claim between the read
 * and the write; deferring it keeps the guard and the balance consistent.
 */
export function finalizeWithQuota(
  db: SubmissionDatabase,
  owner: string,
  input: unknown,
  secret: string,
  readQuota: () => Promise<QuotaRule>,
) {
  return finalizeCore(db, owner, input, secret, readQuota);
}

async function finalizeCore(
  db: SubmissionDatabase,
  owner: string,
  input: unknown,
  secret: string,
  readQuota: () => Promise<QuotaRule>,
) {
  const parsed = validateFinalize(input);
  if (!parsed.ok) return { status: 400 as const, error: "invalid-body", issues: parsed.issues };
  if (!secret) throw new Error("AUTH_SECRET is required");
  const data = parsed.value;
  const hash = createHmac("sha256", secret).update(JSON.stringify(data)).digest("base64url");
  const before = await readSubmission(db, owner, data.idempotencyKey);
  if (!before) return { status: 404 as const, error: "not-found" };
  if (before.status === "succeeded") return before.payloadHmac === hash ? { status: 201 as const, giftCode: data.idempotencyKey } : { status: 409 as const, error: "idempotency-conflict" };
  if (before.status === "failed") return { status: 422 as const, error: before.failureReason ?? "submission-expired" };
  const quota = await readQuota();
  const media = data.gifts.flatMap(gift => gift.content.kind === "photo" ? [{ id: gift.content.image, kind: "photo" }] : gift.content.kind === "bear" ? [{ id: gift.content.audio, kind: "audio" }] : []);
  // Promo quotas live in a table added after the original schema; when it is
  // absent (older databases, fixed-limit tests) the free allowance still applies.
  const quotaTables = await db.query("SELECT to_regclass('digixmas.account_quotas') IS NOT NULL AS present");
  const hasQuotaTable = Boolean(Array.isArray(quotaTables) && quotaTables[0]?.present);
  const bonusExpression = hasQuotaTable
    ? "COALESCE((SELECT sum(bonus_calendars) FROM digixmas.account_quotas WHERE lower(email)=lower($1) AND source IN ('promo','admin')),0)"
    : '0';
  const statements: Statement[] = [
    { text: "SELECT gift_code FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2 FOR UPDATE", values: [data.idempotencyKey, owner] },
    { text: "SELECT 1 / ((EXISTS (SELECT 1 FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2 AND status = 'preparing' AND expires_at > now()))::int)", values: [data.idempotencyKey, owner] },
    // Serialize every finalize for this account, so two different gift codes
    // launched at the same moment cannot both pass the allowance check.
    { text: "SELECT pg_advisory_xact_lock(hashtextextended(lower($1),0))", values: [owner] },
    // Division by zero is the guard: an exhausted allowance aborts the whole
    // transaction and is distinguished from a missing/expired submission by
    // re-reading state in the catch block below.
    ...(quota.exempt ? [] : [{
      text: `SELECT 1 / CASE WHEN ($2 + ${bonusExpression} - (SELECT count(*) FROM digixmas.gifts WHERE lower(sender_email)=lower($1) AND completed_at IS NOT NULL)) > 0 THEN 1 ELSE 0 END`,
      values: [owner, Math.max(0, Math.floor(quota.baseLimit))],
    }]),
    ...media.map(item => ({ text: "SELECT 1 / ((EXISTS (SELECT 1 FROM digixmas.submission_media WHERE media_id=$1 AND gift_code=$2 AND sender_email=$3 AND kind=$4 AND status='ready' AND sha256 IS NOT NULL AND now() < timestamptz '2027-01-31 16:00:00+00'))::int)", values: [item.id, data.idempotencyKey, owner, item.kind] })),
    { text: "INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_name, completed_at, sender_timezone) VALUES ($1, $2, $3, now(), $4)", values: [data.idempotencyKey, owner, data.recipientName, data.timezone] },
    ...data.gifts.flatMap(gift => [
      { text: "INSERT INTO digixmas.gift_days (gift_code, day, type, style) VALUES ($1,$2,$3,$4)", values: [data.idempotencyKey, gift.id, gift.content.kind, gift.content.theme || null] },
      { text: "INSERT INTO digixmas.gift_content (gift_code, day, text, media_url, details) VALUES ($1,$2,$3,$4,$5::jsonb)", values: [data.idempotencyKey, gift.id, gift.content.note || null, gift.content.kind === "photo" ? `media:${gift.content.image}` : gift.content.kind === "bear" ? `media:${gift.content.audio}` : null, JSON.stringify({ signature: gift.content.signature, caption: gift.content.caption, frame: gift.content.frame, dough: gift.content.dough, theme: gift.content.theme, paper: gift.content.paper })] },
      { text: "INSERT INTO digixmas.opens (gift_code, day) VALUES ($1,$2)", values: [data.idempotencyKey, gift.id] },
    ]),
    { text: "UPDATE digixmas.submissions SET status = 'succeeded', payload_hmac = $1, updated_at = now() WHERE gift_code = $2 AND sender_email = $3", values: [hash, data.idempotencyKey, owner] },
  ];
  try {
    await db.transaction(tx => statements.map(statement => tx.query(statement.text, statement.values)));
    return { status: 201 as const, giftCode: data.idempotencyKey };
  } catch (error) {
    if (!(error instanceof Error) || !error.message.toLowerCase().includes("division by zero")) throw error;
    let current = await readSubmission(db, owner, data.idempotencyKey);
    if (!current) return { status: 404 as const, error: "not-found" };
    if (current.status === "succeeded") return current.payloadHmac === hash ? { status: 201 as const, giftCode: data.idempotencyKey } : { status: 409 as const, error: "idempotency-conflict" };
    if (current.status === "preparing") {
      await db.query("UPDATE digixmas.submissions SET status = 'failed', updated_at = now() WHERE gift_code = $1 AND sender_email = $2 AND status = 'preparing' AND expires_at <= now() AND NOT EXISTS (SELECT 1 FROM digixmas.gifts WHERE gift_code = $1)", [data.idempotencyKey, owner]);
      current = await readSubmission(db, owner, data.idempotencyKey);
    }
    if (current?.status === "failed") return { status: 422 as const, error: current.failureReason ?? "submission-expired" };
    if (current?.status === "succeeded") return current.payloadHmac === hash ? { status: 201 as const, giftCode: data.idempotencyKey } : { status: 409 as const, error: "idempotency-conflict" };
    // Quota is checked before media: a sender who is already out of allowance
    // should see `quota-exceeded`, not `media-not-ready`, even though almost
    // every calendar carries a photo or a recording.
    if (current?.status === "preparing" && !quota.exempt) {
      const remaining = await countRemaining(db, owner, quota.baseLimit);
      if (remaining <= 0) return { status: 402 as const, error: "quota-exceeded" };
    }
    if (current?.status === "preparing" && media.length) return { status: 503 as const, error: "media-not-ready" };
    throw error;
  }
}
