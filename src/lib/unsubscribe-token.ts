import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 取消訂閱 token。內容只有 gift_code，用 HMAC 簽章，所以網址裡沒有 email，
 * 也不需要另一張表。輪替 AUTH_SECRET 會讓舊連結失效（可接受：重寄時會拿到新的）。
 */
const secret = () => process.env.AUTH_SECRET ?? "";
const hmac = (code: string) => createHmac("sha256", secret()).update(`unsubscribe:${code}`).digest("base64url").slice(0, 22);

export function unsubscribeToken(code: string): string {
  if (!secret()) throw new Error("缺少 AUTH_SECRET，無法產生取消訂閱 token。");
  return hmac(code);
}

export function verifyUnsubscribe(code: string, token: string): boolean {
  if (!secret()) return false;
  const expected = Buffer.from(hmac(code));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
