import { FIXED_START } from "./countdown";

export function daysUntilFirstGift(timezone: string, now: Date, start = FIXED_START) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Math.max(0, (Date.parse(start) - Date.UTC(+date.year, +date.month - 1, +date.day)) / 86400000);
}
