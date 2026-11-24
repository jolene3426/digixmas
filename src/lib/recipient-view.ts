import { isDayOpen } from "./progress";
import type { GiftDay, DayContent } from "./gift-store";
import type { Progress } from "./progress";
import { mediaRetained } from "./media-retention";

/** Build a recipient response without serialising future gift details. */
export function recipientDays(days: GiftDay[], contents: DayContent[], progress: Progress, now: Date, timeZone: string, preview: boolean) {
  return days.map(day => {
    const unlocked = !preview && isDayOpen(day.day, now, timeZone);
    const content = unlocked ? contents.find(item => item.day === day.day) : undefined;
    return {
      day: day.day,
      type: unlocked ? day.type : null,
      style: unlocked ? day.style : null,
      hung: Boolean(day.hung_date),
      unlocked,
      text: content?.text ?? null,
      details: content?.details ?? null,
      mediaAvailable: mediaRetained(now) && Boolean(content?.media_url?.startsWith("media:")),
      // Private media delivery has not been verified; do not expose stored URLs.
      mediaUrl: null,
      opened: Boolean(progress.opens.find(item => item.day === day.day)?.opened_date),
    };
  });
}
