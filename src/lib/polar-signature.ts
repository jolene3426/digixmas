/**
 * Polar webhook 的簽章驗證（Standard Webhooks 規格）。
 *
 * Polar 用 `webhook-id`、`webhook-timestamp`、`webhook-signature` 三個標頭，
 * 簽章內容是 `{id}.{timestamp}.{rawBody}` 的 HMAC-SHA256，secret 是 base64
 * 且通常帶 `whsec_` 前綴。`webhook-signature` 可能是空白分隔的多個版本，
 * 格式為 `v1,<base64>`，只要任一個符合就算通過。
 *
 * 一定要用「未經解析的原始 body」算簽章 —— 先 JSON.parse 再 stringify 會因為
 * 鍵序與空白改變而永遠對不上。時間戳也必須檢查，避免舊請求被重放。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const DEFAULT_TOLERANCE_SECONDS = 5 * 60;

function secretBytes(secret: string): Buffer {
  const trimmed = secret.trim();
  const base64Part = trimmed.startsWith('whsec_') ? trimmed.slice('whsec_'.length) : trimmed;
  return Buffer.from(base64Part, 'base64');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'missing-headers' | 'invalid-signature' | 'stale-timestamp' };

/**
 * @param rawBody 原始 request body 字串（不是解析後的物件）
 * @param headers 有 get(name) 的物件，Next.js 的 Headers 可直接用
 * @param secret  webhook secret（可帶 whsec_ 前綴）
 * @param now     測試可注入固定時間
 */
export function verifyPolarSignature(
  rawBody: string,
  headers: { get: (name: string) => string | null },
  secret: string,
  now: Date = new Date(),
  toleranceSeconds: number = DEFAULT_TOLERANCE_SECONDS,
): VerifyResult {
  const id = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signatureHeader = headers.get('webhook-signature');
  if (!id || !timestamp || !signatureHeader) return { ok: false, reason: 'missing-headers' };

  const sent = Number(timestamp);
  if (!Number.isFinite(sent)) return { ok: false, reason: 'stale-timestamp' };
  const skew = Math.abs(now.getTime() / 1000 - sent);
  if (skew > toleranceSeconds) return { ok: false, reason: 'stale-timestamp' };

  const expected = createHmac('sha256', secretBytes(secret))
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest('base64');

  for (const candidate of signatureHeader.split(' ')) {
    const [version, value] = candidate.split(',');
    if (version !== 'v1' || !value) continue;
    if (safeEqual(value, expected)) return { ok: true };
  }
  return { ok: false, reason: 'invalid-signature' };
}
