/** Compare server time with the gift's local calendar date in an IANA timezone. */
export function isGiftAvailable(giftDate, serverNow, timeZone) {
  if (!/^2026-12-(19|2[0-5])$/.test(giftDate)) throw new RangeError('Invalid gift date');
  if (!(serverNow instanceof Date) || !Number.isFinite(serverNow.getTime())) throw new RangeError('Invalid server time');
  if (typeof timeZone !== 'string' || !timeZone) throw new RangeError('Invalid timezone');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(serverNow);
  const get = type => parts.find(part => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}` >= giftDate;
}
