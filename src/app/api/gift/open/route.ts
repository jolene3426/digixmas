import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { getGift } from "@/lib/gift-store";
import { openDay, hangDay, isValidTimeZone } from "@/lib/progress";
import { getSettings } from "@/lib/recipient-settings";
import { giftNow } from "@/lib/preview-clock";
import { isUnlockDisabled } from "@/lib/polar-store";

/** 開格與掛樹。開格只記第一次；?from=email 代表從提醒信進來。 */
export async function POST(request: Request) {
  if (!isDbConfigured()) return Response.json({ error: "資料庫尚未設定。" }, { status: 503 });
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return Response.json({ error: "請先用 Google 登入。" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const gift = await getGift(body?.giftCode ?? "");
  if (!gift) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (await isUnlockDisabled(sql() as unknown as Parameters<typeof isUnlockDisabled>[0], gift.gift_code)) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (gift.recipient_email !== email) return Response.json({ error: "只有收件人可以記錄開格。" }, { status: 403 });

  const day = Number(body.day);
  const settings = await getSettings(gift.gift_code);
  const timezone = settings?.timezone ?? (typeof body.timezone === "string" ? body.timezone : "");
  if (!isValidTimeZone(timezone)) return Response.json({ error: "請提供有效的時區。" }, { status: 400 });
  if (body.action === "hang") {
    const ok = await hangDay(gift.gift_code, day, giftNow(gift.gift_code), timezone);
    return Response.json({ ok });
  }
  const result = await openDay(gift.gift_code, day, body.fromEmail === true, giftNow(gift.gift_code), timezone, settings?.start_date ?? undefined);
  if (result === "not-open") return Response.json({ error: "這一天還沒到。" }, { status: 403 });
  if (result === "missing") return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  return Response.json({ ok: true });
}
