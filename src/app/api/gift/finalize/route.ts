import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { finalizeWithQuota, type SubmissionDatabase } from "@/lib/submission-store";
import { hasActivePaidOrder } from "@/lib/polar-store";
import { isQuotaExempt, readNonPaidQuotaLimit, readQuotaLimit } from "@/lib/promo-store";
import { ensureProfile } from "@/lib/account-store";

export async function POST(request: Request) {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const user = (await auth())?.user;
  const email = user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) return reply({ error: "configuration-unavailable" }, 503);
  const configured = process.env.APP_ORIGIN?.trim();
  let origin: URL | null = null;
  // 優先用這次請求實際打到的來源：每個 Preview 部署都有自己的網址，
  // APP_ORIGIN 是固定寫死的專案別名，用它組的分享連結會缺部署那段，
  // 成功頁文字框的連結就對不上使用者實際在用的站。本地／測試請求不是
  // https 時退回 APP_ORIGIN。
  try {
    const requestOrigin = new URL(request.url);
    if (requestOrigin.protocol === "https:" && !requestOrigin.username && !requestOrigin.password) origin = requestOrigin;
  } catch { /* fall through to APP_ORIGIN */ }
  if (!origin) {
    try {
      if (!configured) throw new Error("missing configuration");
      const parsed = new URL(configured);
      if (parsed.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))) throw new Error("invalid origin");
      if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) throw new Error("invalid origin");
      origin = parsed;
    } catch { return reply({ error: "configuration-unavailable" }, 503); }
  }
  const body = await request.json().catch(() => null);

  // The allowance check lives inside the finalize transaction, under an
  // advisory lock, so two tabs cannot both slip through on the last credit.
  // The limit (plan + promo credit) is read only once that lock is held, so a
  // promo claimed a moment ago counts even if the studio counter was stale.
  // Retrying an already-succeeded calendar must never be blocked by it.
  const db = sql() as unknown as SubmissionDatabase;
  await ensureProfile(db, email, user?.name);
  const result = await finalizeWithQuota(db, email, body, secret, async () => {
    if (isQuotaExempt(process.env, email)) return { baseLimit: 1, exempt: true };
    // 付過錢的帳號額度無上限（與註冊時的檢查一致）。只在註冊放行、打包時
    // 仍擋的話，付費帳號一樣會在 finalize 的額度 guard 被攔下、回
    // 402 quota-exceeded。
    const baseLimit = await readQuotaLimit(db, email);
    if (await hasActivePaidOrder(db, email)) {
      // 同時把「不靠付款能送幾份」帶進交易：打包時超過這個數的日曆
      // 才綁訂單，免費／親友額度內的日曆不綁，退款才不會誤傷；綁定
      // 和打包成功寫在同一筆交易裡，不會漏記。
      return { baseLimit, exempt: true, paid: true, nonPaidLimit: await readNonPaidQuotaLimit(db, email) };
    }
    return { baseLimit, exempt: false };
  });
  if (result.status !== 201) return reply(result, result.status);

  return reply({ calendarId: result.giftCode, publicKey: result.giftCode, shareUrl: new URL(`/gift/${encodeURIComponent(result.giftCode)}`, origin.origin).toString() }, 201);
}
