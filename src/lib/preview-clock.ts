/** Preview-only clock for one explicitly configured synthetic gift. */
export function giftNow(code: string, now = new Date()): Date {
  if (process.env.VERCEL_ENV !== 'preview' || !code || code !== process.env.DIGIXMAS_PREVIEW_CLOCK_GIFT) return now;
  const configured = process.env.DIGIXMAS_PREVIEW_CLOCK_TIME;
  if (!configured) return now;
  const time = new Date(configured);
  return Number.isFinite(time.getTime()) ? time : now;
}
