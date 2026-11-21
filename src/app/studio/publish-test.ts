import type { SenderView } from "@/storage/types";
import type { Gift } from "./gifts";

/** Local test integration. Cloud persistence and draft recovery are not yet connected. */
export async function publishTestCalendar(gifts: (Gift | null)[], recipientName: string): Promise<string> {
  if (gifts.length !== 7 || gifts.some(gift => !gift)) throw new Error("請完成七份禮物。");
  const request = async (url: string, method: string, body: unknown) => {
    const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(response.status === 401 ? "請先返回首頁使用 Google 登入。" : "無法保存測試日曆，請稍後重試。" );
    return result;
  };
  const created = await request("/api/calendars", "POST", { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const calendar = created.calendar as SenderView;
  async function upload(data: string | undefined, kind: "photo" | "audio") {
    if (!data || !data.startsWith("data:")) throw new Error(kind === "photo" ? "請先完成照片裁切。" : "請先錄製語音。");
    const blob = await (await fetch(data)).blob();
    const form = new FormData();
    form.set("calendarId", calendar.id);
    form.set("kind", kind);
    form.set("file", blob, kind);
    const response = await fetch("/api/media", { method: "POST", body: form });
    if (!response.ok) throw new Error("照片或錄音上傳失敗，請重試。");
    return (await response.json()).mediaId as string;
  }
  const updates = [];
  for (const [index, maybeGift] of gifts.entries()) {
    const gift = maybeGift!;
    const slot = calendar.slots[index];
    const image = gift.type === "photo" ? await upload(gift.photo, "photo") : "";
    const audio = gift.type === "bear" ? await upload(gift.audio, "audio") : "";
    updates.push({ id: slot.id, date: `2026-12-${19 + index}`, ifVersion: slot.version, content: { version: slot.version, content: { kind: gift.type, title: "", note: gift.text, signature: gift.signature, caption: gift.caption ?? "", frame: gift.frame ?? 0, dough: gift.dough ?? "原味", image, audio, theme: "" } } });
  }
  await request(`/api/calendars/${encodeURIComponent(calendar.id)}/gifts`, "PUT", { updates });
  const published = await request(`/api/calendars/${encodeURIComponent(calendar.id)}/publish`, "POST", { recipientName });
  return new URL(`/gift/${encodeURIComponent(published.publicKey)}`, window.location.origin).toString();
}
