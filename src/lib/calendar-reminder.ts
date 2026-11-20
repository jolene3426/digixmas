const desired = Date.UTC(2026, 11, 19, 18, 30);
const eventTime = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace('.000', '');

/** Return the instant corresponding to Dec 19, 18:30 in the chosen IANA zone. */
export function reminderStart(timeZone: string): Date {
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let instant = desired;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
    const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    if (local === desired) return new Date(instant);
    instant += desired - local;
  }
  throw new RangeError('Unable to resolve reminder time');
}

export function googleReminderUrl(timeZone: string): string {
  const start = reminderStart(timeZone);
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({ action: 'TEMPLATE', text: 'DigiXmas：第一份禮物', dates: `${eventTime(start)}/${eventTime(end)}`, stz: timeZone, etz: timeZone, details: '今天可以回 DigiXmas 工作台打開第一份禮物。' }).toString();
  return url.toString();
}

/** Floating time follows the calendar application's local timezone. */
export function appleReminderIcs(uid: string, now: Date): string {
  if (!/^[a-f0-9-]+$/i.test(uid) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid calendar event');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiXmas//Reminder//ZH', 'BEGIN:VEVENT', `UID:${uid}@digixmas`, `DTSTAMP:${eventTime(now)}`, 'DTSTART:20261219T183000', 'DTEND:20261219T184500', 'SUMMARY:DigiXmas：第一份禮物', 'DESCRIPTION:今天可以回 DigiXmas 工作台打開第一份禮物。', 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:DigiXmas：第一份禮物', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
