import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { isGiftCode } from "@/lib/gift-code";
import { acknowledgeSubmission, closeSubmission, expireSubmission, readSubmission, type SubmissionDatabase } from "@/lib/submission-store";

export async function GET(_request: Request, context: { params: Promise<{ code: string }> }) {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const { code } = await context.params;
  if (!isGiftCode(code)) return reply({ error: "not-found" }, 404);
  const entry = await readSubmission(sql() as unknown as SubmissionDatabase, email, code);
  if (!entry) return reply({ error: "not-found" }, 404);
  return reply({ idempotencyKey: code, status: entry.status, createdAt: entry.createdAt, updatedAt: entry.updatedAt, expiresAt: entry.expiresAt, ...(entry.status === "succeeded" ? { calendarId: code } : {}), ...(entry.failureReason ? { error: entry.failureReason } : {}) });
}

export async function PATCH(request: Request, context: { params: Promise<{ code: string }> }) {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const { code } = await context.params;
  if (!isGiftCode(code)) return reply({ error: "not-found" }, 404);
  const action = (await request.json().catch(() => null))?.action;
  const db = sql() as unknown as SubmissionDatabase;
  if (action === "close") {
    const entry = await closeSubmission(db, email, code);
    return entry ? reply({ idempotencyKey: code, status: entry.status, ...(entry.status === "succeeded" ? { calendarId: code } : {}), ...(entry.failureReason ? { error: entry.failureReason } : {}) }) : reply({ error: "not-found" }, 404);
  }
  if (action === "expire") {
    const status = await expireSubmission(db, email, code);
    return status ? reply({ idempotencyKey: code, status }) : reply({ error: "not-found" }, 404);
  }
  if (action === "acknowledge") {
    const result = await acknowledgeSubmission(db, email, code);
    if (result === "not-found") return reply({ error: "not-found" }, 404);
    if (result === "not-terminal") return reply({ error: "not-terminal" }, 409);
    return reply({ acknowledged: true });
  }
  return reply({ error: "invalid-body" }, 400);
}
