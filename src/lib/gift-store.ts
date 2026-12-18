import 'server-only';
import { sql } from "@/lib/db";
import { isGiftCode, makeGiftCode } from "./gift-code";

export type Gift = {
  allow_early_start?: boolean;
  sender_timezone?: string | null;
  gift_code: string;
  sender_email: string;
  sender_name: string | null;
  recipient_name: string | null;
  recipient_email: string | null;
  completed_at: string | null;
  sender_country: string | null;
  recipient_country: string | null;
};

export type GiftDay = { day: number; type: string; style: string | null; hung_date: string | null; hung_at?: string | null };
export type DayContent = { day: number; text: string | null; media_url: string | null; details?: Record<string, unknown> };

export type CalendarInput = {
  senderEmail: string;
  senderName?: string;
  recipientName: string;
  days: { day: number; type: string; style?: string | null; text?: string | null; mediaUrl?: string | null }[];
};

type TransactionClient = { transaction(build: (tx: { query(text: string, params?: unknown[]): unknown }) => unknown[]): Promise<unknown> };

/** The calendar becomes visible only when all seven days commit successfully. */
export async function createCalendarTransaction(db: TransactionClient, code: string, input: CalendarInput): Promise<void> {
  const days = [...input.days].sort((a, b) => a.day - b.day);
  if (days.length !== 7 || days.some((day, index) => day.day !== index + 1)) throw new Error("一份日曆必須剛好七天。");
  await db.transaction(tx => [
    tx.query("insert into digixmas.gifts (gift_code, sender_email, sender_name, recipient_name, completed_at) values ($1,$2,$3,$4,now())", [code, input.senderEmail, input.senderName ?? null, input.recipientName]),
    ...days.flatMap(day => [
      tx.query("insert into digixmas.gift_days (gift_code, day, type, style) values ($1,$2,$3,$4)", [code, day.day, day.type, day.style ?? null]),
      tx.query("insert into digixmas.gift_content (gift_code, day, text, media_url) values ($1,$2,$3,$4)", [code, day.day, day.text ?? null, day.mediaUrl ?? null]),
      tx.query("insert into digixmas.opens (gift_code, day) values ($1,$2)", [code, day.day]),
    ]),
  ]);
}

/** 建立一份已鎖定的七日曆；不保存製作中草稿。 */
export async function createCalendar(input: CalendarInput): Promise<string> {
  const q = sql() as unknown as TransactionClient;
  for (let attempt = 0; ; attempt++) {
    const code = makeGiftCode();
    try {
      await createCalendarTransaction(q, code, input);
      return code;
    } catch (error) {
      if (attempt < 4 && typeof error === "object" && error !== null && "code" in error && error.code === "23505" && "constraint" in error && error.constraint === "gifts_pkey") continue;
      throw error;
    }
  }
}

export async function getGift(code: string): Promise<Gift | null> {
  if (!isGiftCode(code)) return null;
  const rows = await sql()`select * from digixmas.gifts where gift_code = ${code}`;
  return (rows[0] as Gift) ?? null;
}

export async function getDays(code: string): Promise<GiftDay[]> {
  const rows = await sql()`select day, type, style, hung_date, hung_at from digixmas.gift_days where gift_code = ${code} order by day`;
  return rows as unknown as GiftDay[];
}

export async function getContents(code: string): Promise<DayContent[]> {
  const rows = await sql()`select day, text, media_url, details from digixmas.gift_content where gift_code = ${code} order by day`;
  return rows as unknown as DayContent[];
}

/** 確認送出：寫 completed_at，之後內容與日期安排鎖住。 */
export async function completeGift(code: string): Promise<boolean> {
  const rows = await sql()`update digixmas.gifts set completed_at = now() where gift_code = ${code} and completed_at is null returning gift_code`;
  return rows.length > 0;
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
