import { createHmac } from "node:crypto";
import { isGiftCode } from "./gift-code";
import { validateFinalize } from "./finalize-validation";

type Row = Record<string, unknown>;
type Statement = { text: string; values: unknown[] };
export type SubmissionDatabase = {
  query(text: string, values?: unknown[]): Promise<Row[]>;
  transaction(build: (tx: { query(text: string, values?: unknown[]): unknown }) => unknown[]): Promise<unknown>;
};

/** Register only an identifier; never persist unsent gift contents. */
export async function registerSubmission(db: SubmissionDatabase, owner: string, code: string): Promise<boolean> {
  if (!isGiftCode(code)) return false;
  await db.query("INSERT INTO digixmas.submissions (gift_code, sender_email, status) SELECT $1, $2, 'preparing' WHERE NOT EXISTS (SELECT 1 FROM digixmas.gifts WHERE gift_code = $1) ON CONFLICT (gift_code) DO NOTHING", [code, owner]);
  const rows = await db.query("SELECT gift_code FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2", [code, owner]);
  return rows.length === 1;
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

/** One atomic transaction locks and commits the registered calendar and seven gifts. */
export async function finalizeSubmission(db: SubmissionDatabase, owner: string, input: unknown, secret: string) {
  const parsed = validateFinalize(input);
  if (!parsed.ok) return { status: 400 as const, error: "invalid-body", issues: parsed.issues };
  if (!secret) throw new Error("AUTH_SECRET is required");
  const data = parsed.value;
  const hash = createHmac("sha256", secret).update(JSON.stringify(data)).digest("base64url");
  const before = await readSubmission(db, owner, data.idempotencyKey);
  if (!before) return { status: 404 as const, error: "not-found" };
  if (before.status === "succeeded") return before.payloadHmac === hash ? { status: 201 as const, giftCode: data.idempotencyKey } : { status: 409 as const, error: "idempotency-conflict" };
  if (before.status === "failed") return { status: 422 as const, error: before.failureReason ?? "submission-expired" };
  const media = data.gifts.flatMap(gift => gift.content.kind === "photo" ? [{ id: gift.content.image, kind: "photo" }] : gift.content.kind === "bear" ? [{ id: gift.content.audio, kind: "audio" }] : []);
  const statements: Statement[] = [
    { text: "SELECT gift_code FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2 FOR UPDATE", values: [data.idempotencyKey, owner] },
    { text: "SELECT 1 / ((EXISTS (SELECT 1 FROM digixmas.submissions WHERE gift_code = $1 AND sender_email = $2 AND status = 'preparing' AND expires_at > now()))::int)", values: [data.idempotencyKey, owner] },
    ...media.map(item => ({ text: "SELECT 1 / ((EXISTS (SELECT 1 FROM digixmas.submission_media WHERE media_id=$1 AND gift_code=$2 AND sender_email=$3 AND kind=$4 AND status='ready' AND sha256 IS NOT NULL AND now() < timestamptz '2027-01-31 16:00:00+00'))::int)", values: [item.id, data.idempotencyKey, owner, item.kind] })),
    { text: "INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_name, completed_at, sender_timezone) VALUES ($1, $2, $3, now(), $4)", values: [data.idempotencyKey, owner, data.recipientName, data.timezone] },
    ...data.gifts.flatMap(gift => [
      { text: "INSERT INTO digixmas.gift_days (gift_code, day, type, style) VALUES ($1,$2,$3,$4)", values: [data.idempotencyKey, gift.id, gift.content.kind, gift.content.theme || null] },
      { text: "INSERT INTO digixmas.gift_content (gift_code, day, text, media_url, details) VALUES ($1,$2,$3,$4,$5::jsonb)", values: [data.idempotencyKey, gift.id, gift.content.note || null, gift.content.kind === "photo" ? `media:${gift.content.image}` : gift.content.kind === "bear" ? `media:${gift.content.audio}` : null, JSON.stringify({ signature: gift.content.signature, caption: gift.content.caption, frame: gift.content.frame, dough: gift.content.dough, theme: gift.content.theme, paper: gift.content.paper })] },
      { text: "INSERT INTO digixmas.opens (gift_code, day) VALUES ($1,$2)", values: [data.idempotencyKey, gift.id] },
    ]),
    { text: "INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status) VALUES ($1,'sender_done',0,'queued')", values: [data.idempotencyKey] },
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
    if (current?.status === "preparing" && media.length) return { status: 503 as const, error: "media-not-ready" };
    throw error;
  }
}
