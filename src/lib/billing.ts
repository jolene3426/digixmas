/**
 * 付費解鎖的總開關。只接受字串 "true"：沒設、設成 false，或打錯字，
 * 一律視為關閉，避免金鑰先放進環境就意外開始收費。
 *
 * 這是伺服器環境變數，不使用 NEXT_PUBLIC_ 前綴；前端只收到伺服器判斷後
 * 的 boolean。Polar webhook 不受這個開關影響，退款事件仍須照常處理。
 */
export function isBillingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.BILLING_ENABLED === "true";
}
