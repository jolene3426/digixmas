export function allowanceLabel(quota: { remaining: number | null; exempt: boolean }) {
  if (quota.exempt) return { en: "Available: unlimited", zh: "可製作：不限" };
  const count = quota.remaining;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return null;
  return { en: `Available: ${count} calendar${count === 1 ? "" : "s"}`, zh: `可製作：${count} 個` };
}
