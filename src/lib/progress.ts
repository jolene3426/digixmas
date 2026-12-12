import 'server-only';
import { sql } from "@/lib/db";
import { isGiftCode } from "./gift-code";
import { FIXED_START, giftDate, localDay } from "./countdown";
import { getGift } from "./gift-store";

/**
 * 開格與掛樹。兩者都只記第一次，重複呼叫不會覆蓋。
 * 是否到期以伺服器時間與收件者時區的當地日期判斷。
 */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone }).format(); return true; } catch { return false; }
}

export function isDayOpen(day: number, now = new Date(), timeZone = "UTC", start = FIXED_START): boolean {
  if (!Number.isInteger(day) || day < 1 || day > 7 || Number.isNaN(now.getTime()) || !isValidTimeZone(timeZone)) return false;
  return localDay(now, timeZone) >= giftDate(start, day);
}

export async function openDay(code: string, day: number, fromEmail: boolean, now = new Date(), timeZone = "UTC", start = FIXED_START): Promise<"ok" | "not-open" | "missing"> {
  if (!isGiftCode(code) || !Number.isInteger(day) || day < 1 || day > 7) return "missing";
  if (!(await getGift(code))) return "missing";
  if (!isDayOpen(day, now, timeZone, start)) return "not-open";
  await sql()`
    update digixmas.opens set opened_date = (${now.toISOString()}::timestamptz AT TIME ZONE ${timeZone})::date, opened_at = ${now.toISOString()}::timestamptz, from_email = ${fromEmail}
     where gift_code = ${code} and day = ${day} and opened_date is null`;
  return "ok";
}

export async function hangDay(code: string, day: number, now = new Date(), timeZone = "UTC"): Promise<boolean> {
  if (!isGiftCode(code) || !Number.isInteger(day) || day < 1 || day > 7 || Number.isNaN(now.getTime()) || !isValidTimeZone(timeZone)) return false;
  const rows = await sql()`
    update digixmas.gift_days set hung_date = (${now.toISOString()}::timestamptz AT TIME ZONE ${timeZone})::date, hung_at = ${now.toISOString()}::timestamptz
     where gift_code = ${code} and day = ${day} and hung_date is null
       and exists (select 1 from digixmas.opens o where o.gift_code = ${code} and o.day = ${day} and o.opened_date is not null)
    returning day`;
  return rows.length > 0;
}

export type Progress = {
  opens: { day: number; opened_date: string | null; opened_at?: string | null; from_email: boolean }[];
  hung: { day: number; hung_date: string | null }[];
};

export async function getProgress(code: string): Promise<Progress> {
  const q = sql();
  const opens = await q`select day, opened_date, opened_at, from_email from digixmas.opens where gift_code = ${code} order by day`;
  const hung = await q`select day, hung_date from digixmas.gift_days where gift_code = ${code} order by day`;
  return { opens: opens as unknown as Progress["opens"], hung: hung as unknown as Progress["hung"] };
}
