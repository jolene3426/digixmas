import { getToken } from "next-auth/jwt";
import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { packingMode } from "@/lib/countdown";
import { isValidTimeZone } from "@/lib/progress";
import { readQuota } from "@/lib/promo-store";
import type { SubmissionDatabase } from "@/lib/submission-store";
import { wechatAccount } from "@/lib/wechat-login";
import { checkoutConfig } from "@/lib/wechat-pay";
import { reconcile, startOrder } from "@/lib/wechat-store";

const reply = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const config = checkoutConfig();
  if (!config) return reply({}, 404);
  if (!isDbConfigured() || !process.env.AUTH_SECRET) return reply({}, 503);
  if (request.headers.get("origin") !== config.origin) return reply({}, 403);
  const email = (await auth())?.user?.email;
  if (!email) return reply({}, 401);
  const token = await getToken({ req: request, secret: process.env.AUTH_SECRET, secureCookie: true });
  const openid = token?.wechatOpenId;
  if (typeof openid !== "string" || wechatAccount(config.appId, openid) !== email) return reply({}, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.timezone !== "string" || !isValidTimeZone(body.timezone) ||
      !["start","check"].includes(body.action)) return reply({}, 400);
  if (body.account !== email) return reply({}, 409);
  const db = sql() as unknown as SubmissionDatabase;
  try {
    await reconcile(db, config, email);
    const quota = await readQuota(db, email);
    if (quota.remaining !== 0) return reply({ available: true });
    if (body.action === "check") return reply({ available: false });
    if (packingMode(new Date(), body.timezone) === "closed") return reply({}, 410);
    return reply({ params: await startOrder(db, config, openid) });
  } catch { return reply({}, 502); }
}
