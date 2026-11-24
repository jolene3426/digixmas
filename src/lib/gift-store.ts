import { sql } from "./db";
import { isGiftCode, makeGiftCode } from "./gift-code";
import { sendMail } from "./send-mail";

export type Gift = {
  gift_code: string;
  sender_email: string;
  sender_name: string | null;
  recipient_name: string | null;
  recipient_email: string | null;
  completed_at: string | null;
  sender_country: string | null;
  recipient_country: string | null;
};

export type GiftDay = { day: number; type: string; style: string | null; hung_date: string | null };
export type DayContent = { day: number; text: string | null; media_url: string | null };

export type CalendarInput = {
  senderEmail: string;
  senderName?: string;
  recipientName: string;
  days: { day: number; type: string; style?: string | null; text?: string | null; mediaUrl?: string | null }[];
};

/** 建立一份七日曆。completed_at = null 表示還在製作，內容可改。 */
export async function createCalendar(input: CalendarInput): Promise<string> {
  const q = sql();
  const days = [...input.days].sort((a, b) => a.day - b.day);
  if (days.length !== 7 || days.some((d, i) => d.day !== i + 1)) throw new Error("一份日曆必須剛好七天。");

  for (let attempt = 0; ; attempt++) {
    const code = makeGiftCode();
    const inserted = await q`
      insert into digixmas.gifts (gift_code, sender_email, sender_name, recipient_name)
      values (${code}, ${input.senderEmail}, ${input.senderName ?? null}, ${input.recipientName})
      on conflict (gift_code) do nothing
      returning gift_code`;
    if (inserted.length === 0) { if (attempt < 4) continue; throw new Error("無法產生唯一禮物代碼。"); }
    for (const d of days) {
      await q`insert into digixmas.gift_days (gift_code, day, type, style) values (${code}, ${d.day}, ${d.type}, ${d.style ?? null})`;
      await q`insert into digixmas.gift_content (gift_code, day, text, media_url) values (${code}, ${d.day}, ${d.text ?? null}, ${d.mediaUrl ?? null})`;
      await q`insert into digixmas.opens (gift_code, day) values (${code}, ${d.day})`;
    }
    return code;
  }
}

export async function getGift(code: string): Promise<Gift | null> {
  if (!isGiftCode(code)) return null;
  const rows = await sql()`select * from digixmas.gifts where gift_code = ${code}`;
  return (rows[0] as Gift) ?? null;
}

export async function getDays(code: string): Promise<GiftDay[]> {
  const rows = await sql()`select day, type, style, hung_date from digixmas.gift_days where gift_code = ${code} order by day`;
  return rows as unknown as GiftDay[];
}

export async function getContents(code: string): Promise<DayContent[]> {
  const rows = await sql()`select day, text, media_url from digixmas.gift_content where gift_code = ${code} order by day`;
  return rows as unknown as DayContent[];
}

/**
 * 確認送出：寫 completed_at，之後內容與日期安排鎖住，並寄 ① 製作完成信給寄件人。
 * 寄信失敗不影響已鎖定的內容，排程會依 email_log 補寄。
 */
export async function completeGift(code: string): Promise<boolean> {
  const rows = await sql()`update digixmas.gifts set completed_at = now() where gift_code = ${code} and completed_at is null returning gift_code, sender_email`;
  if (rows.length === 0) return false;
  try {
    await sendMail(code, { kind: "sender_done", audience: "sender", to: rows[0].sender_email as string });
  } catch (error) {
    console.error("sender_done 寄送失敗，等排程補寄", error);
  }
  return true;
}

export const isLocked = (gift: Gift) => gift.completed_at !== null;

/** 送出後改內容要擋下來。 */
export async function updateDay(code: string, day: number, patch: { type?: string; style?: string | null; text?: string | null; mediaUrl?: string | null }): Promise<boolean> {
  const gift = await getGift(code);
  if (!gift || isLocked(gift)) return false;
  const q = sql();
  if (patch.type !== undefined) await q`update digixmas.gift_days set type = ${patch.type}, style = ${patch.style ?? null} where gift_code = ${code} and day = ${day}`;
  if (patch.text !== undefined || patch.mediaUrl !== undefined) {
    await q`update digixmas.gift_content set text = coalesce(${patch.text ?? null}, text), media_url = coalesce(${patch.mediaUrl ?? null}, media_url) where gift_code = ${code} and day = ${day}`;
  }
  return true;
}
