import { isWechatAccount } from "@/lib/wechat-account";
import { auth } from "@/auth";
import { isDbConfigured } from "@/lib/db";
import { getGift, getDays, getContents } from "@/lib/gift-store";
import { resolveLogin } from "@/lib/access";
import { getProgress, isValidTimeZone } from "@/lib/progress";
import { earlyConfirmationLanguage, getSettings, saveSettings, settingsTimeZone } from "@/lib/recipient-settings";
import { recipientDays } from "@/lib/recipient-view";
import { giftNow } from "@/lib/preview-clock";
import { getProfile } from "@/lib/account-store";
import { displayName } from "@/lib/display-name";
import { sql } from "@/lib/db";
import type { SubmissionDatabase } from "@/lib/submission-store";
import { configuredReminderProvider } from "@/lib/reminder-provider-config";
import { dispatchReminder } from "@/lib/reminder-dispatch";
import { giftUrl } from "@/lib/gift-url";
import { isUnlockDisabled } from "@/lib/polar-store";

/** 收件人進入禮物頁：決定 preview / bound / enter / blocked，並回傳可見內容。 */
export async function POST(request: Request) {
  if (!isDbConfigured()) return Response.json({ error: "資料庫尚未設定。" }, { status: 503 });
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return Response.json({ error: "請先用 Google 登入。" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (body?.expectedAccountEmail !== undefined && body.expectedAccountEmail !== email) {
    return Response.json({ error: "account-changed" }, { status: 409 });
  }
  const code = body?.giftCode ?? "";
  // 全額退款的日曆必須真的打不開。只把 calendar_unlocks.enabled 設成 false
  // 沒有用 —— 收禮頁是看 gifts 表決定有沒有這份禮物，所以這裡直接擋掉，
  // 讓收件人與寄件人預覽都拿到同一句「找不到這份禮物」，而不是看到一份
  // 還打得開、內容完好的日曆。資料本身不刪，之後要恢復只要把 enabled 改回 true。
  if (await isUnlockDisabled(sql() as unknown as Parameters<typeof isUnlockDisabled>[0], code)) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });

  let settings = await getSettings(code);
  const timezone = typeof body?.timezone === "string" ? body.timezone : settings?.timezone ?? "";
  if (!isValidTimeZone(timezone)) return Response.json({ error: "請提供有效的時區。" }, { status: 400 });
  const countryHeader = request.headers.get("x-vercel-ip-country");
  const country = countryHeader && /^[A-Z]{2}$/.test(countryHeader) ? countryHeader : null;

  const now = giftNow(code);
  const result = await resolveLogin(code, email, country, { timezone, now });
  if (result.action === "missing") return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (result.action === "blocked") return Response.json({ error: "這份禮物已經有收件人了。" }, { status: 403 });
  if (result.action !== "preview") {
    settings = await getSettings(code);
    if (!settings?.timezone) {
      const saved = await saveSettings(code, { timezone });
      if (saved) settings = { ...saved, start_date: settings?.start_date };
    }
  }

  const [days, contents, progress] = await Promise.all([
    getDays(code), getContents(code), getProgress(code),
  ]);
  const preview = result.action === "preview";
  const senderName = displayName(result.gift.sender_name) ?? await getProfile(sql() as unknown as SubmissionDatabase, result.gift.sender_email);

  return Response.json({
    action: result.action,
    startEarly: result.gift.allow_early_start === true,
    recipientName: result.gift.recipient_name,
    senderName,
    calendarUrl: giftUrl(result.gift.gift_code, process.env.APP_ORIGIN, process.env.NODE_ENV),
    previewTestDate: process.env.VERCEL_ENV === 'preview' && code === process.env.DIGIXMAS_PREVIEW_CLOCK_GIFT && process.env.DIGIXMAS_PREVIEW_CLOCK_TIME ? now.toISOString() : null,
    days: recipientDays(days, contents, progress, now, settings?.timezone ?? timezone, preview, settings?.start_date ?? undefined),
    settings: preview ? null : settings,
  });
}

/** 收件人第一次填名字與同意收信。 */
export async function PATCH(request: Request) {
  if (!isDbConfigured()) return Response.json({ error: "資料庫尚未設定。" }, { status: 503 });
  const session = await auth();
  if (!session?.user?.email) return Response.json({ error: "請先用 Google 登入。" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (body?.timezone !== undefined && (typeof body.timezone !== "string" || !isValidTimeZone(body.timezone))) return Response.json({ error: "請提供有效的時區。" }, { status: 400 });
  const gift = await getGift(body?.giftCode ?? "");
  if (!gift) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (await isUnlockDisabled(sql() as unknown as Parameters<typeof isUnlockDisabled>[0], gift.gift_code)) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (gift.recipient_email !== session.user.email) return Response.json({ error: "只有收件人可以修改設定。" }, { status: 403 });
  if (body?.confirmationLanguage !== undefined && !['zh', 'en'].includes(body.confirmationLanguage)) return Response.json({ error: 'invalid-language' }, { status: 400 });
  if (body?.language !== undefined && !['zh', 'en'].includes(body.language)) return Response.json({ error: 'invalid-language' }, { status: 400 });
  const timezone = settingsTimeZone(gift, typeof body.timezone === "string" ? body.timezone : undefined);
  if (isWechatAccount(session.user.email) && body?.emailConsent === true)
    return Response.json({ error: "email-unavailable" }, { status: 400 });
  const confirmationLanguage = earlyConfirmationLanguage(body?.emailConsent, body?.confirmationLanguage, timezone, new Date());
  // 使用者當下在畫面上選的介面語言。之後所有排程提醒信都跟著它，沒有紀錄時才在寫 outbox 那步回退中文。
  const language = body?.language === 'zh' || body?.language === 'en' ? body.language : undefined;

  const settings = await saveSettings(gift.gift_code, {
    name: typeof body.name === "string" ? body.name.slice(0, 40) : undefined,
    timezone,
    emailConsent: typeof body.emailConsent === "boolean" ? body.emailConsent : undefined,
    confirmationLanguage,
    language,
  });
  let confirmationEmail: 'sent' | 'unknown' | 'missing' | 'not-configured' = 'missing';
  if (confirmationLanguage && settings?.email_consent) {
    let confirmProvider: ReturnType<typeof configuredReminderProvider> = null;
    try {
      confirmProvider = configuredReminderProvider(process.env);
    } catch (error) {
      console.error('recipient-confirm-not-sent', { giftCode: gift.gift_code, reason: error instanceof Error ? error.message : String(error) });
    }
    if (!confirmProvider) {
      confirmationEmail = 'not-configured';
      console.error('recipient-confirm-not-sent', { giftCode: gift.gift_code, reason: 'reminder-provider-not-configured' });
    } else {
      try {
        const result = await dispatchReminder(sql() as unknown as SubmissionDatabase, gift.gift_code, 'recipient_confirm', 0, new Date(), confirmProvider);
        confirmationEmail = result === 'sent' || result === 'unknown' ? result : 'missing';
      } catch (error) {
        confirmationEmail = 'unknown';
        console.error('recipient-confirm-dispatch-failed', { giftCode: gift.gift_code, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return Response.json({ settings, confirmationEmail });
}
