function localNow(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new RangeError('Invalid server time');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Decides which recipient reminder is eligible; sending and deduplication are handled elsewhere. */
export function recipientReminder({ now, index, consent, openedDays, startSent, finalSent, catchupCount }) {
  if (typeof consent !== 'boolean' || typeof startSent !== 'boolean' || typeof finalSent !== 'boolean' || !Array.isArray(openedDays) || openedDays.some(day => !Number.isInteger(day) || day < 19 || day > 25) || !Number.isInteger(catchupCount) || catchupCount < 0) throw new TypeError('Invalid reminder state');
  const { date, minute } = localNow(now);
  // Existing callers use Dec 19–25 as slot identifiers; a supplied index
  // represents the recipient's actual local day in the seven-day sequence.
  if (!consent) return null;
  if (index === undefined && !/^2026-12-(19|2[0-5])$/.test(date)) return null;
  if (index !== undefined && (!Number.isInteger(index) || index < 1 || index > 7)) return null;
  const day = index === undefined ? Number(date.slice(-2)) : index + 18;
  const opened = new Set(openedDays);
  if (day === 19) return minute >= 1110 && !startSent && !opened.has(19) ? 'start' : null;
  if (day === 25 && !opened.has(25)) return minute >= 1110 && !finalSent ? 'final' : null;
  if (day === 25 && finalSent) return null;
  return minute >= 1110 && catchupCount < 2 && !opened.has(day - 1) ? 'catchup' : null;
}

/** One sender reminder when the calendar is still unbound on Dec 21. */
export function senderReminderDue({ now, bound, sent }) {
  if (typeof bound !== 'boolean' || typeof sent !== 'boolean') throw new TypeError('Invalid reminder state');
  const { date, minute } = localNow(now);
  return date === '2026-12-21' && minute >= 1110 && !bound && !sent;
}
