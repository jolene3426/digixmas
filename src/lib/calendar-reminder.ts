import { countdownLabel, FIXED_START, giftDate } from './countdown';

const desired = Date.UTC(2026, 11, 19, 18, 30);
const eventTime = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const APPLE_TITLE = '到 DigiXmas領取今天的聖誕驚喜';
const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
const details = (text: string, giftLink?: string | null) => giftLink ? `${text}\n${giftLink}` : text;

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

export function googleReminderUrl(timeZone: string, giftLink?: string | null): string {
  const start = reminderStart(timeZone);
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({ action: 'TEMPLATE', text: 'DigiXmas：第一份禮物', dates: `${eventTime(start)}/${eventTime(end)}`, stz: timeZone, etz: timeZone, details: details('今天可以回 DigiXmas 工作坊打開第一份禮物。', giftLink) }).toString();
  return url.toString();
}

/** Floating time follows the calendar application's local timezone. */
export function appleReminderIcs(uid: string, now: Date, giftLink?: string | null, start = FIXED_START, lang = "zh"): string {
  if (!/^[a-f0-9-]+$/i.test(uid) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid calendar event');
  if (start < FIXED_START) {
    const events = Array.from({ length: 7 }, (_, index) => {
      const day = giftDate(start, index + 1).replaceAll("-", "");
      const label = countdownLabel(index + 1);
      const title = label + (lang === "en" ? " · Open your DigiXmas gift" : " · 打開今天的 DigiXmas 禮物");
      return ["BEGIN:VEVENT", `UID:${uid}-${index}@digixmas`, `DTSTAMP:${eventTime(now)}`,
        `DTSTART:${day}T183000`, `DTEND:${day}T184500`, `SUMMARY:${title}`,
        `DESCRIPTION:${icsText(details(title, giftLink))}`, "BEGIN:VALARM", "TRIGGER:PT0M",
        "ACTION:DISPLAY", `DESCRIPTION:${title}`, "END:VALARM", "END:VEVENT"];
    });
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DigiXmas//Countdown//EN", ...events.flat(), "END:VCALENDAR", ""].join("\r\n");
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiXmas//Reminder//ZH', 'BEGIN:VEVENT', `UID:${uid}@digixmas`, `DTSTAMP:${eventTime(now)}`, 'DTSTART:20261219T183000', 'DTEND:20261219T184500', `SUMMARY:${icsText(APPLE_TITLE)}`, `DESCRIPTION:${icsText(details('今天可以回 DigiXmas 領取禮物。', giftLink))}`, ...(giftLink ? [`URL:${giftLink}`] : []), 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(APPLE_TITLE)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

/** Remaining 2026 gift days after the first opening, in the recipient's zone. */
export function remainingReminderDays(openedAt: Date, timeZone: string): number[] {
  if (!Number.isFinite(openedAt.getTime())) throw new RangeError('Invalid opening time');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(openedAt).map(part => [part.type, part.value]));
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  if (day >= '2026-12-25') return [];
  const start = day < '2026-12-19' ? 19 : Number(parts.day) + 1;
  return Array.from({ length: 26 - start }, (_, index) => start + index);
}

/** Build an invitation for the remaining daily 18:30 reminders after first opening. */
export function dailyGoogleReminderUrl(openedAt: Date, timeZone: string, giftLink?: string | null): string | null {
  const days = remainingReminderDays(openedAt, timeZone);
  if (!days.length) return null;
  const start = localDateTimeInstant(days[0], timeZone);
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const url = new URL('https://calendar.google.com/calendar/render');
  url.search = new URLSearchParams({
    action: 'TEMPLATE', text: 'DigiXmas：打開今天的禮物',
    dates: `${eventTime(start)}/${eventTime(end)}`, stz: timeZone, etz: timeZone,
    recur: `RRULE:FREQ=DAILY;COUNT=${days.length}`,
    details: details('今天可以回 DigiXmas 工作坊打開禮物。', giftLink),
  }).toString();
  return url.toString();
}

/** Floating local times keep the daily series at 18:30 in the calendar's timezone. */
export function dailyAppleReminderIcs(uid: string, openedAt: Date, timeZone: string, now: Date, giftLink?: string | null): string | null {
  if (!/^[a-f0-9-]+$/i.test(uid) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid calendar event');
  const days = remainingReminderDays(openedAt, timeZone);
  if (!days.length) return null;
  const first = days[0];
  const last = days.at(-1)!;
  const ymd = (day: number) => `202612${String(day).padStart(2, '0')}`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DigiXmas//Reminder//ZH', 'BEGIN:VEVENT',
    `UID:${uid}-daily@digixmas`, `DTSTAMP:${eventTime(now)}`,
    `DTSTART:${ymd(first)}T183000`, `DTEND:${ymd(first)}T184500`,
    `SUMMARY:${icsText(APPLE_TITLE)}`, `DESCRIPTION:${icsText(details('今天可以回 DigiXmas 領取禮物。', giftLink))}`, ...(giftLink ? [`URL:${giftLink}`] : []),
    `RRULE:FREQ=DAILY;UNTIL=${ymd(last)}T184500`,
    'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(APPLE_TITLE)}`,
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

function localDateTimeInstant(day: number, timeZone: string): Date {
  const target = Date.UTC(2026, 11, day, 18, 30);
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
    const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    if (local === target) return new Date(instant);
    instant += target - local;
  }
  throw new RangeError('Unable to resolve reminder time');
}
