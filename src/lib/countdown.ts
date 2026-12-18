export const FIXED_START = "2026-12-19";
export const LAST_PACKING_DAY = "2026-12-31";

// Only apply this policy to unfinished calendars. Saved calendars keep their original mode.
export function packingMode(now: Date, timeZone: string) {
  const day = localDay(now, timeZone);
  if (day > LAST_PACKING_DAY) return "closed";
  return day > FIXED_START ? "packed" : "choice";
}

export function localDay(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map(key => parts.find(p => p.type === key)?.value).join("-");
}

// Work in civil dates. Adding 24 hours to a local instant breaks at DST changes.
export function giftDate(start: string, day: number) {
  const date = new Date(start + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + day - 1);
  return date.toISOString().slice(0, 10);
}
export function giftNumber(start: string, today: string) {
  return 1 + (Date.parse(today) - Date.parse(start)) / 86400000;
}
export function countdownLabel(day: number) {
  return day === 7 ? "D-Day" : `D-${7 - day}`;
}
