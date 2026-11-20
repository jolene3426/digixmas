import { sql } from "./db";
import { isGiftCode } from "./gift-code";
import { getGift, type Gift } from "./gift-store";

export type LoginResult =
  | { action: "preview"; gift: Gift }        // 寄件人：只看不寫
  | { action: "bound"; gift: Gift }          // 這次綁定成功
  | { action: "enter"; gift: Gift }          // 已是收件人
  | { action: "blocked"; gift: Gift }        // 已有別人是收件人
  | { action: "missing" };

/**
 * 收件人綁定：第一個非寄件人登入者寫入 recipient_email，且永久不變。
 * 用單一 SQL 的 where 條件保證併發下也只有一個人綁得上去。
 */
export async function resolveLogin(code: string, email: string): Promise<LoginResult> {
  if (!isGiftCode(code)) return { action: "missing" };
  const gift = await getGift(code);
  if (!gift) return { action: "missing" };
  if (gift.sender_email === email) return { action: "preview", gift };
  if (gift.recipient_email === email) return { action: "enter", gift };
  if (gift.recipient_email) return { action: "blocked", gift };

  const rows = await sql()`
    update digixmas.gifts
       set recipient_email = ${email}, bound_date = current_date, recipient_country = ${country()}
     where gift_code = ${code} and recipient_email is null and sender_email <> ${email}
    returning *`;
  if (rows.length > 0) return { action: "bound", gift: rows[0] as Gift };

  // 同時有人搶先綁定，重讀一次決定是 enter 還是 blocked。
  const after = await getGift(code);
  if (!after) return { action: "missing" };
  return after.recipient_email === email ? { action: "enter", gift: after } : { action: "blocked", gift: after };
}

// Vercel 注入的國家代碼；本機執行時沒有，回 null。
const country = () => (globalThis as { __vercelCountry?: string }).__vercelCountry ?? null;
