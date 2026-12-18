export const treePositions = [[40,26],[60,41],[33,49],[53,62],[27,75],[74,77],[50,87]] as const;
export const treeLights = [[50,5],[40,18],[55,21],[64,25],[29,31],[48,34],[71,38],[30,43],[41,47],[61,48],[76,53],[22,58],[36,61],[52,64],[68,66],[82,70],[18,76],[32,79],[46,80],[64,83],[79,85],[26,89],[57,92],[71,93]] as const;
export const treeCrop = [156,251,1488,1906] as const;
export const ornamentHeight = .17 * 419 / 328;
export const treeAsset = "/v14/receiver-christmas-tree.webp";

export function christmasDays(date: string) {
  return Math.max(0, (Date.parse("2026-12-25") - Date.parse(date)) / 86400000);
}

export function treeState(date: string, slots: readonly {date: string; progress: {openedAt: string | null; hangingAt: string | null}}[]) {
  const count = slots.filter(slot => slot.progress.hangingAt).length;
  return {
    count,
    remaining: slots.length - count,
    more: slots.some(slot => slot.date <= date && !slot.progress.hangingAt),
    complete: slots.length === 7 && count === 7,
    snow: date >= (slots[6]?.date ?? "2026-12-25") && slots.length === 7 && count === 7,
  };
}

export function receiverTreeCopy(date: string, pending: boolean, status: ReturnType<typeof treeState>, w: (zh: string, en: string) => string, end = "2026-12-25", flexible = end !== "2026-12-25") {
  if (pending) return {
    title: w("掛上你的禮物！", "Hang your gift!"),
    subtitle: w("把禮物拖到聖誕樹上，或點一下掛上", "Drag your gift onto the tree, or tap it to hang"),
  };
  if (!status.complete && !status.more && status.remaining > 0 && date < end) return {
    title: w("太棒啦！", "Sweeet!"),
    subtitle: flexible ? w("記得明天也要回來", "Come back tomorrow!") : w("記得明天也要回來", `${status.remaining} more gifts until Christmas Day`),
  };
  if (status.complete) return {
    title: flexible ? w("倒數完成！", "Countdown complete!") : w("聖誕快樂！", "Merry Christmas!"),
    subtitle: w("一起創造更多美好的回憶吧", "Cheers to making\nmore memories together"),
  };
  return {
    title: w("太棒了！", "Sweet!"),
    subtitle: w("還有其他禮物等著你拆開呢", "Looks like there's more to unwrap"),
  };
}

export function ornamentRotation(position: number) {
  return position % 2 ? 9 : -9;
}


export type RectLike = { left: number; right: number; top: number; bottom: number; width: number; height: number };

/**
 * A drop counts when the gift's centre reaches the tree (with a forgiving
 * margin), or when a meaningful part of the gift overlaps it. Judging only
 * the fingertip made visually-successful drops fail at the tree's edge.
 */
export function isGiftDropTarget(gift: RectLike, tree: RectLike, tolerance = 36) {
  const centerX = gift.left + gift.width / 2;
  const centerY = gift.top + gift.height / 2;
  if (centerX >= tree.left - tolerance && centerX <= tree.right + tolerance &&
      centerY >= tree.top - tolerance && centerY <= tree.bottom + tolerance) return true;
  const overlapWidth = Math.max(0, Math.min(gift.right, tree.right) - Math.max(gift.left, tree.left));
  const overlapHeight = Math.max(0, Math.min(gift.bottom, tree.bottom) - Math.max(gift.top, tree.top));
  const giftArea = gift.width * gift.height;
  return giftArea > 0 && overlapWidth * overlapHeight >= giftArea * 0.2;
}

export function pointerGesture(start: { x: number; y: number }, end: { x: number; y: number }, threshold = 10) {
  return Math.hypot(end.x - start.x, end.y - start.y) <= threshold ? "tap" : "drag";
}

type HangCalendar = {
  id: string;
  slots: Array<{ id: number; progress: { openedAt: string | null; hangingAt: string | null } }>;
};

export function markGiftHanging<T extends HangCalendar>(calendar: T, id: number, hangingAt: string): T {
  return {
    ...calendar,
    slots: calendar.slots.map(slot => slot.id === id
      ? { ...slot, progress: { ...slot.progress, hangingAt } }
      : slot),
  };
}

/** Roll back only the exact optimistic value, never a newer server state. */
export function restoreGiftHanging<T extends HangCalendar>(current: T, previous: T, id: number, optimisticAt: string): T {
  if (current.id !== previous.id) return current;
  const currentSlot = current.slots.find(slot => slot.id === id);
  const previousSlot = previous.slots.find(slot => slot.id === id);
  if (!currentSlot || !previousSlot || currentSlot.progress.hangingAt !== optimisticAt) return current;
  return {
    ...current,
    slots: current.slots.map(slot => slot.id === id
      ? { ...slot, progress: { ...slot.progress, hangingAt: previousSlot.progress.hangingAt } }
      : slot),
  };
}

/**
 * Publish the optimistic calendar synchronously, then save in the background.
 * The caller does not need a recipient refresh to show the hung gift.
 */
export async function saveOptimisticHang<T extends HangCalendar>({
  calendar, id, hangingAt, request, onOptimistic, onRollback,
}: {
  calendar: T;
  id: number;
  hangingAt: string;
  request: () => Promise<void>;
  onOptimistic: (calendar: T) => void;
  onRollback: (previous: T, optimisticAt: string) => void;
}) {
  onOptimistic(markGiftHanging(calendar, id, hangingAt));
  try {
    await request();
  } catch (error) {
    onRollback(calendar, hangingAt);
    throw error;
  }
}
