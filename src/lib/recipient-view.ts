import { isDayOpen } from "./progress";
import type { GiftDay, DayContent } from "./gift-store";
import type { Progress } from "./progress";
import { mediaRetained } from "./media-retention";

/** Build a recipient response without serialising future gift details. */
export function recipientDays(days: GiftDay[], contents: DayContent[], progress: Progress, now: Date, timeZone: string, preview: boolean) {
  return days.map(day => {
    const unlocked = !preview && isDayOpen(day.day, now, timeZone);
    const content = unlocked ? contents.find(item => item.day === day.day) : undefined;
    const opened = progress.opens.find(item => item.day === day.day);
    const openedAt = opened?.opened_at ?? opened?.opened_date ?? null;
    return {
      day: day.day,
      date: `2026-12-${18 + day.day}`,
      type: unlocked ? day.type : null,
      style: unlocked ? day.style : null,
      hung: Boolean(day.hung_date),
      hangingAt: day.hung_at ?? day.hung_date ?? null,
      unlocked,
      text: content?.text ?? null,
      details: content?.details ?? null,
      mediaAvailable: mediaRetained(now) && Boolean(content?.media_url?.startsWith("media:")),
      // Private media delivery has not been verified; do not expose stored URLs.
      mediaUrl: null,
      opened: Boolean(openedAt),
      openedAt,
    };
  });
}

/** Senders see details only after the recipient actually opened the gift. */
export function senderDays(days: GiftDay[], contents: DayContent[], progress: Progress, now: Date, timeZone: string) {
  return recipientDays(days, contents, progress, now, timeZone, false).map(day => day.opened && day.unlocked ? day : { ...day, type: null, style: null, text: null, details: null, mediaAvailable: false });
}
