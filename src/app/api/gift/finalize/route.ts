import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { finalizeWithQuota, type SubmissionDatabase } from "@/lib/submission-store";
import { bindUnlockForCalendar, hasActivePaidOrder } from "@/lib/polar-store";
import { isQuotaExempt, readQuotaLimit } from "@/lib/promo-store";

export async function POST(request: Request) {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const secret = process.env.AUTH_SECRET?.trim();
  const configured = process.env.APP_ORIGIN?.trim();
  let origin: URL;
  try {
    if (!secret || !configured) throw new Error("missing configuration");
    origin = new URL(configured);
    if (origin.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))) throw new Error("invalid origin");
    if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("invalid origin");
  } catch { return reply({ error: "configuration-unavailable" }, 503); }
  const body = await request.json().catch(() => null);

  // The allowance check lives inside the finalize transaction, under an
  // advisory lock, so two tabs cannot both slip through on the last credit.
  // The limit (plan + promo credit) is read only once that lock is held, so a
  // promo claimed a moment ago counts even if the studio counter was stale.
  // Retrying an already-succeeded calendar must never be blocked by it.
  const db = sql() as unknown as SubmissionDatabase;
  const result = await finalizeWithQuota(db, email, body, secret, async () => {
    if (isQuotaExempt(process.env, email)) return { baseLimit: 1, exempt: true };
    // 付過錢的帳號額度無上限（與註冊時的檢查一致）。只在註冊放行、打包時
    // 仍擋的話，付費帳號一樣會在 finalize 的額度 guard 被攔下、回
    // 402 quota-exceeded。
    const baseLimit = await readQuotaLimit(db, email);
    if (await hasActivePaidOrder(db, email)) return { baseLimit, exempt: true };
    return { baseLimit, exempt: false };
  });
  if (result.status !== 201) return reply(result, result.status);

  // 打包成功後才綁訂單。只有「付款之後才建立、且確實動用到付費額度」的這份
  // 日曆會綁上 order_id，之後全額退款時才收得回來。失敗不影響打包結果
  // ——日曆已經存在，綁定問題留給記錄與人工查看。
  try {
    const rows = await db.query("SELECT completed_at FROM digixmas.gifts WHERE gift_code=$1 AND lower(sender_email)=lower($2)", [result.giftCode, email]) as Array<{ completed_at: string | Date }>;
    const completedAt = rows[0]?.completed_at;
    if (completedAt) await bindUnlockForCalendar(db as never, email, result.giftCode, completedAt);
  } catch (error) {
    console.error("[polar] unlock binding failed", { giftCode: result.giftCode, message: error instanceof Error ? error.message : String(error) });
  }

  return reply({ calendarId: result.giftCode, publicKey: result.giftCode, shareUrl: new URL(`/gift/${encodeURIComponent(result.giftCode)}`, origin.origin).toString() }, 201);
}
