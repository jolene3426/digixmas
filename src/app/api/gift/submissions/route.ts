import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { isGiftCode } from "@/lib/gift-code";
import { hasActivePaidOrder } from "@/lib/polar-store";
import { readSubmission, registerSubmission, type SubmissionDatabase } from "@/lib/submission-store";
import { isQuotaExempt, readQuotaLimit } from "@/lib/promo-store";

/**
 * The allowance used by an authenticated account: the plan limit, plus any
 * promo credit, unless the server has exempted the address from limits.
 *
 * `readQuotaLimit` composes plan + bonus once. The result is a total and is
 * passed straight through as `baseLimit`, which the stores treat as inclusive.
 */
async function quotaRuleFor(db: SubmissionDatabase, email: string) {
  if (isQuotaExempt(process.env, email)) return { baseLimit: 1, exempt: true };
  return { baseLimit: await readQuotaLimit(db, email), exempt: false };
}

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const body = await request.json().catch(() => null);
  const code = typeof body?.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!isGiftCode(code)) return reply({ error: "invalid-body" }, 400);
  const db = sql() as unknown as SubmissionDatabase;
  const quotaRule = await quotaRuleFor(db, email);
  // 付過錢的帳號額度無上限：免費額度用完後，第 2 份起的日曆不再被擋。
  // 沒這一行時，付費帳號建立新日曆仍回 402 quota-exceeded，而前端又
  // 沒有任何付費入口，結帳流程等於走不到。
  const paid = quotaRule.exempt ? false : await hasActivePaidOrder(db, email);
  const registered = await registerSubmission(db, email, code, paid ? { ...quotaRule, exempt: true } : quotaRule);
  if (registered === "quota-exceeded") return reply({ error: "quota-exceeded" }, 402);
  if (!registered) return reply({ error: "not-found" }, 404);
  const entry = await readSubmission(db, email, code);
  if (!entry) return reply({ error: "not-found" }, 404);
  return reply({ idempotencyKey: code, status: entry.status, createdAt: entry.createdAt, updatedAt: entry.updatedAt, expiresAt: entry.expiresAt, ...(entry.status === "succeeded" ? { calendarId: code } : {}), ...(entry.failureReason ? { error: entry.failureReason } : {}) });
}

export async function GET(request: Request) {
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const query = new URL(request.url).searchParams;
  const cursor = query.get("cursor");
  const limitString = query.get("limit");
  const limit = limitString === null ? 20 : Number(limitString);
  if ((cursor !== null && (!/^[1-9]\d{0,18}$/.test(cursor) || BigInt(cursor) > BigInt("9223372036854775807"))) ||
      (limitString !== null && !/^[1-9]\d*$/.test(limitString)) || !Number.isInteger(limit) || limit > 50) return reply({ error: "invalid-cursor" }, 400);
  const rows = await sql().query("SELECT sequence, gift_code, status, failure_reason, created_at, updated_at, expires_at FROM digixmas.submissions WHERE sender_email = $1 AND acknowledged_at IS NULL AND ($2::bigint IS NULL OR sequence < $2::bigint) ORDER BY sequence DESC LIMIT $3", [email, cursor, limit + 1]);
  const page = rows.slice(0, limit);
  return reply({ submissions: page.map(row => ({ idempotencyKey: row.gift_code, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at, expiresAt: row.expires_at, ...(row.status === "succeeded" ? { calendarId: row.gift_code } : {}), ...(row.status === "failed" ? { error: row.failure_reason ?? 'submission-expired' } : {}) })), nextCursor: rows.length > limit ? String(page[page.length - 1].sequence) : null });
}
