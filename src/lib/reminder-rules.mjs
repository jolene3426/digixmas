function localNow(now, timeZone) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid server time');
  if (typeof timeZone !== 'string' || !timeZone) throw new RangeError('Invalid timezone');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Decides which recipient reminder is eligible; sending and deduplication are handled elsewhere. */
export function recipientReminder({ now, timeZone, consent, openedDays, startSent, finalSent, catchupCount, catchupMinute }) {
  if (typeof consent !== 'boolean' || typeof startSent !== 'boolean' || typeof finalSent !== 'boolean' || !Array.isArray(openedDays) || openedDays.some(day => !Number.isInteger(day) || day < 19 || day > 25) || !Number.isInteger(catchupCount) || catchupCount < 0 || (catchupMinute != null && (!Number.isInteger(catchupMinute) || catchupMinute < 0 || catchupMinute >= 1440))) throw new TypeError('Invalid reminder state');
  const { date, minute } = localNow(now, timeZone);
  if (!consent || !/^2026-12-(19|2[0-5])$/.test(date)) return null;
  const day = Number(date.slice(-2));
  const opened = new Set(openedDays);
  if (day === 19) return minute >= 1110 && !startSent && !opened.has(19) ? 'start' : null;
  if (day === 25 && !opened.has(25)) return minute >= 1110 && !finalSent ? 'final' : null;
  if (day === 25 && finalSent) return null;
  return catchupMinute != null && minute >= catchupMinute && catchupCount < 2 && !opened.has(day - 1) ? 'catchup' : null;
}

/** One sender reminder when the calendar is still unbound on Dec 21. */
export function senderReminderDue({ now, timeZone, bound, sent }) {
  if (typeof bound !== 'boolean' || typeof sent !== 'boolean') throw new TypeError('Invalid reminder state');
  const { date, minute } = localNow(now, timeZone);
  return date === '2026-12-21' && minute >= 1110 && !bound && !sent;
}
