import { sql } from "./db";
import { isGiftCode } from "./gift-code";
import { getGift } from "./gift-store";

/**
 * 開格與掛樹。兩者都只記第一次，重複呼叫不會覆蓋。
 * 是否到期以伺服器時間判斷：12/19 起算第 N 天的 00:00（伺服器時區 UTC）之後才可開。
 */
const FIRST_DAY = Date.UTC(2026, 11, 19);

export function isDayOpen(day: number, now = new Date()): boolean {
  return now.getTime() >= FIRST_DAY + (day - 1) * 86_400_000;
}

export async function openDay(code: string, day: number, fromEmail: boolean, now = new Date()): Promise<"ok" | "not-open" | "missing"> {
  if (!isGiftCode(code) || day < 1 || day > 7) return "missing";
  if (!(await getGift(code))) return "missing";
  if (!isDayOpen(day, now)) return "not-open";
  await sql()`
    update digixmas.opens set opened_date = current_date, from_email = ${fromEmail}
     where gift_code = ${code} and day = ${day} and opened_date is null`;
  return "ok";
}

export async function hangDay(code: string, day: number): Promise<boolean> {
  if (!isGiftCode(code) || day < 1 || day > 7) return false;
  const rows = await sql()`
    update digixmas.gift_days set hung_date = current_date
     where gift_code = ${code} and day = ${day} and hung_date is null
    returning day`;
  return rows.length > 0;
}

export type Progress = {
  opens: { day: number; opened_date: string | null; from_email: boolean }[];
  hung: { day: number; hung_date: string | null }[];
};

export async function getProgress(code: string): Promise<Progress> {
  const q = sql();
  const opens = await q`select day, opened_date, from_email from digixmas.opens where gift_code = ${code} order by day`;
  const hung = await q`select day, hung_date from digixmas.gift_days where gift_code = ${code} order by day`;
  return { opens: opens as unknown as Progress["opens"], hung: hung as unknown as Progress["hung"] };
}
