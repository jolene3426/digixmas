import { isWechatAccount } from "@/lib/wechat-account";
import { isDbConfigured, sql } from '@/lib/db';
import { isBillingEnabled } from '@/lib/billing';
import { packingMode } from '@/lib/countdown';
import { isValidTimeZone } from '@/lib/progress';
import { createCheckout, hashIp, normalizePolarCurrency, readPolarConfig, visitorIp } from '@/lib/polar-store';
import type { PolarCurrency } from '@/lib/polar-store';
import { POLAR_PRICES } from '@/lib/polar-store';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * 建立 Polar Checkout。只有已登入的帳號能呼叫，因為 order 回來時要靠
 * external_customer_id（= email）對回帳號。
 *
 * 這裡不回傳金鑰或上游錯誤原文：使用者只需要知道「能不能去付款」。
 */
export async function POST(request: Request) {
  // 總開關沒開時，這條路由視同不存在。Webhook 不在這裡擋：緊急關閉收費
  // 後，Polar 的退款事件仍要能進來停用已付費建立的日曆。
  if (!isBillingEnabled()) return reply({ error: 'not-found' }, 404);
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);

  // 設定檢查放在登入檢查之前：金鑰沒填時，未登入的使用者也該拿到明確的
  // 503 payment-unavailable，而不是先被擋在 401 或在 auth() 裡爆掉。
  // 錯誤訊息是通用的，不會透露缺哪個變數。
  const config = readPolarConfig(process.env);
  if ('error' in config) {
    // 設定不完整時不要把缺哪個變數的完整名字回給前端，只留在 server log。
    console.error('polar checkout misconfigured', config.missing.join(','));
    return reply({ error: 'payment-unavailable' }, 503);
  }

  // 幣別是可選的：前端會送它顯示的那個價格對應的幣別（中文介面 NT$88 送
  // twd、英文介面 US$2.99 送 usd），讓結帳金額跟按鈕上看到的一致。沒送
  // 時沿用舊行為，由 Polar 依訪客 IP 決定。送了不認識的幣別就直接 400，
  // 不能讓一個拼錯的字串悄悄變成別的價格。
  const body = (await request.json().catch(() => ({}))) as { currency?: unknown; timezone?: unknown } | null;
  const requested = body?.currency;
  const currency: PolarCurrency | undefined = requested === undefined || requested === null
    ? undefined
    : normalizePolarCurrency(requested) ?? undefined;
  if (requested !== undefined && requested !== null && currency === undefined) {
    return reply({ error: 'invalid-currency' }, 400);
  }
  // Older clients omit the zone; retain the original Taipei season for them.
  const timezone = body?.timezone ?? 'Asia/Taipei';
  if (typeof timezone !== 'string' || !isValidTimeZone(timezone)) return reply({ error: 'invalid-timezone' }, 400);
  if (packingMode(new Date(), timezone) === 'closed') return reply({ error: 'season-closed' }, 410);

  // auth 用動態 import：金鑰沒填時不載入 auth 模組（它依賴 next/server），
  // 所以沒設定也能乾淨地回 503；也讓本地測試不靠瀏覽器就能驗這條路。
  const { auth } = await import('@/auth');
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);

  if (isWechatAccount(email)) return reply({ error: 'wrong-provider' }, 403);
  const ip = visitorIp(request.headers);
  const appUrl = process.env.NEXTAUTH_URL?.replace(/\/$/, '') || new URL(request.url).origin;

  const result = await createCheckout(sql() as never, config, {
    accountEmail: email.toLowerCase(),
    ipHash: ip ? hashIp(ip) : null,
    customerIp: ip,
    appUrl,
    currency,
  });

  if (!result.ok) {
    if (result.reason === 'config') return reply({ error: 'payment-unavailable' }, 503);
    if (result.reason === 'record') return reply({ error: 'checkout-record-failed', retryable: true }, 502);
    // 上游狀態碼只是一個數字，不含任何敏感資訊；把它帶回前端，瀏覽器
    // 測試才能直接看到 Polar 拒絕的原因（401 金鑰、403 scope、404 商品、
    // 422 格式），不用每次都去翻 Vercel log。
    return reply({ error: 'checkout-failed', retryable: true, upstreamStatus: result.status ?? null }, 502);
  }

  return reply({
    checkoutId: result.checkoutId,
    url: result.url,
    // 這只是「預期價格」，實際金額以 Polar 判定後 webhook 回報為準。
    expectedPrices: POLAR_PRICES,
  });
}
