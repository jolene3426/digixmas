export function daysUntilFirstGift(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Math.max(0, (Date.UTC(2026, 11, 19) - Date.UTC(+date.year, +date.month - 1, +date.day)) / 86400000);
}
