export function receiverDate(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(now);
  return ["year", "month", "day"].map(part => parts.find(value => value.type === part)?.value).join("-");
}

export function showTomorrowReminder(date: string) {
  return date >= '2026-12-19' && date <= '2026-12-24';
}

export function calendarState(date: string, slots: readonly {date: string; progress: {openedAt: string | null}}[]) {
  const end = slots[6]?.date ?? "2026-12-25";
  const afterChristmas = date > end;
  const allOpened = slots.length === 7 && slots.every(slot => slot.progress.openedAt);
  const missed = slots.some(slot => slot.date < date && !slot.progress.openedAt);
  const todayOpened = slots.some(slot => slot.date === date && slot.progress.openedAt);
  return {
    afterChristmas,
    subtitle: allOpened ? "all" : afterChristmas ? "remaining" : todayOpened ? "opened" : "tap",
    supporting: afterChristmas ? "blank" : missed ? "catch-up" : date === end ? "christmas" : "countdown",
    daysRemaining: Math.max(0, (Date.parse(end) - Date.parse(date)) / 86400000),
  } as const;
}
