import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { finalizeWithQuota, type SubmissionDatabase } from "@/lib/submission-store";
import { isQuotaExempt, readQuota } from "@/lib/promo-store";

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
    return { baseLimit: (await readQuota(db, email)).limit ?? 1, exempt: false };
  });
  if (result.status !== 201) return reply(result, result.status);
  return reply({ calendarId: result.giftCode, publicKey: result.giftCode, shareUrl: new URL(`/gift/${encodeURIComponent(result.giftCode)}`, origin.origin).toString() }, 201);
}
