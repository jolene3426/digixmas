import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { createCheckout, hashIp, readPolarConfig, visitorIp } from '@/lib/polar-store';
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
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);

  const config = readPolarConfig(process.env);
  if ('error' in config) {
    // 設定不完整時不要把缺哪個變數的完整名字回給前端，只留在 server log。
    console.error('polar checkout misconfigured', config.missing.join(','));
    return reply({ error: 'payment-unavailable' }, 503);
  }

  const ip = visitorIp(request.headers);
  const appUrl = process.env.NEXTAUTH_URL?.replace(/\/$/, '') || new URL(request.url).origin;

  const result = await createCheckout(sql() as never, config, {
    accountEmail: email.toLowerCase(),
    ipHash: ip ? hashIp(ip) : null,
    customerIp: ip,
    appUrl,
  });

  if (!result.ok) {
    if (result.reason === 'config') return reply({ error: 'payment-unavailable' }, 503);
    return reply({ error: 'checkout-failed', retryable: true }, 502);
  }

  return reply({
    checkoutId: result.checkoutId,
    url: result.url,
    // 這只是「預期價格」，實際金額以 Polar 判定後 webhook 回報為準。
    expectedPrices: POLAR_PRICES,
  });
}
