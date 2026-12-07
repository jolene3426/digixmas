import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * 付款回跳頁查詢「這筆 checkout 到底付款成功沒」。
 *
 * 只回「確認中／已完成／已退款」。解鎖只認 webhook 寫進資料庫的紀錄，
 * 所以使用者從 Polar 跳回來看到「確認中」是正常的，不是錯誤。
 */
export async function GET(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);

  const checkoutId = new URL(request.url).searchParams.get('checkout')?.trim();
  if (!checkoutId) return reply({ error: 'missing-checkout' }, 400);

  const rows = await sql()`
    SELECT c.status, c.account_email, o.status AS order_status
    FROM digixmas.polar_checkouts c
    LEFT JOIN digixmas.polar_orders o ON o.checkout_id = c.id
    WHERE c.id = ${checkoutId}`;
  const row = (rows as unknown as Record<string, unknown>[])[0];

  // 別人的 checkout 一律當不存在，避免用 id 探測他人付款狀態。
  if (!row || String(row.account_email).toLowerCase() !== email.toLowerCase()) {
    return reply({ error: 'not-found' }, 404);
  }

  const status = String(row.order_status ?? row.status ?? 'created');
  const state =
    status === 'paid' ? 'paid' : status === 'refunded' || status === 'partially_refunded' ? status : 'confirming';
  return reply({ state });
}
