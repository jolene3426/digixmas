import { isDbConfigured, sql } from '@/lib/db';
import { handlePolarEvent, readPolarConfig, type PolarEvent } from '@/lib/polar-store';
import { verifyPolarSignature } from '@/lib/polar-signature';

const reply = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * Polar webhook。
 *
 * 幾個不能省的順序：
 * 1. 先拿「原始字串」body，簽章必須對原始位元組算。
 * 2. 驗簽章失敗就 401，且不碰資料庫。
 * 3. 驗過才 JSON.parse，壞掉的 JSON 回 400。
 * 4. 業務處理失敗回 500，讓 Polar 重送；重送通常會因為 last_event_id 變成
 *    duplicate，不會重複解鎖。唯一例外是本地誤判成部分退款的全額退款，
 *    重送同事件時會重新分類並停用日曆。
 */
export async function POST(request: Request) {
  const secret = process.env.POLAR_WEBHOOK_SECRET?.trim();
  if (!secret) {
    console.error('polar webhook missing POLAR_WEBHOOK_SECRET');
    return reply({ error: 'webhook-unavailable' }, 503);
  }
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);

  const rawBody = await request.text();
  const verified = verifyPolarSignature(rawBody, request.headers, secret);
  if (!verified.ok) {
    // 不把 reason 的細節回給呼叫方，避免成為探測工具。
    return reply({ error: 'invalid-signature' }, 401);
  }

  let event: PolarEvent;
  try {
    event = JSON.parse(rawBody) as PolarEvent;
  } catch {
    return reply({ error: 'invalid-json' }, 400);
  }

  const eventId = request.headers.get('webhook-id') ?? '';
  const config = readPolarConfig(process.env);
  if ('error' in config) {
    console.error('polar webhook misconfigured', config.missing.join(','));
    return reply({ error: 'webhook-unavailable' }, 503);
  }

  try {
    const outcome = await handlePolarEvent(sql() as never, config, event, eventId);
    if (outcome.outcome === 'rejected') return reply({ error: outcome.reason }, outcome.status);
    // 其餘一律 200：Polar 收到 200 就不再重送，已經記錄過的事件重送也不會重複解鎖。
    return reply({ ok: true, outcome: outcome.outcome });
  } catch (error) {
    // 不寫出完整 error 物件（可能夾帶參數與金鑰片段），只記訊息。
    console.error('polar webhook failed', error instanceof Error ? error.message : 'unknown');
    return reply({ error: 'processing-failed' }, 500);
  }
}
