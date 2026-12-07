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
    snow: date === "2026-12-25" && slots.length === 7 && count === 7,
  };
}

// 收禮人頁面副標題：拖曳中顯示拖曳提示；12/25 顯示聖誕快樂；其他日子提醒明天再回來。
export function receiverSubtitle(date: string, pending: boolean, w: (zh: string, en: string) => string) {
  if (pending) return w("把禮物拖到聖誕樹上就會自動掛好囉！", "Drag your gift onto the tree");
  if (date === "2026-12-25") return w("聖誕快樂！", "Merry Christmas!");
  return w("明天記得也要回來哦", "Remember to come back tomorrow!");
}
