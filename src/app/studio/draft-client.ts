import type { GiftContent, SenderView } from "@/storage/types";
import type { Gift } from "./gifts";

async function request(url: string, method = "GET", body?: unknown) {
  const response = await fetch(url, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 409 || result.error === "version-mismatch") throw new Error("這份草稿已在其他視窗更新，請返回工作台重新開啟。");
    throw new Error(response.status === 401 ? "請先使用 Google 登入。" : "無法儲存或讀取草稿，請檢查連線後重試。");
  }
  return result;
}

export async function createDraft(): Promise<SenderView> {
  return (await request("/api/calendars", "POST", { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })).calendar;
}

export async function loadDraft(id: string): Promise<SenderView> {
  const calendar: SenderView = (await request(`/api/calendars/${encodeURIComponent(id)}`)).calendar;
  if (calendar.status !== "draft") throw new Error("這份日曆已鎖定，不能再編輯。");
  return calendar;
}

const senderMedia = (id: string) => `/api/media/${encodeURIComponent(id)}?role=sender`;

export function giftsFromDraft(calendar: SenderView): (Gift | null)[] {
  return calendar.slots.map(({ content }) => content.kind ? {
    type: content.kind, text: content.note, signature: content.signature, caption: content.caption,
    frame: content.frame, dough: content.dough, crop: content.crop,
    photo: content.image ? senderMedia(content.image) : undefined,
    photoSource: content.originalImage ? senderMedia(content.originalImage) : undefined,
    audio: content.audio ? senderMedia(content.audio) : undefined,
  } : null);
}

export async function saveDraft(calendar: SenderView, gifts: (Gift | null)[], uploaded: Map<string, string>): Promise<SenderView> {
  async function mediaId(data: string | undefined, kind: "photo" | "audio", original = false): Promise<string> {
    if (!data) return "";
    if (data.startsWith("data:")) {
      const key = `${kind}:${original ? "original" : "visible"}:${data}`;
      const cached = uploaded.get(key);
      if (cached) return cached;
      const blob = await (await fetch(data)).blob();
      const form = new FormData();
      form.set("calendarId", calendar.id); form.set("kind", kind); form.set("file", blob, kind);
      const response = await fetch("/api/media", { method: "POST", body: form });
      if (!response.ok) throw new Error("照片或錄音無法保存，請檢查連線後重試。");
      const id = (await response.json()).mediaId as string;
      uploaded.set(key, id);
      return id;
    }
    const url = new URL(data, window.location.origin);
    const match = url.origin === window.location.origin && /^\/api\/media\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (!match) throw new Error("無法讀取原本的照片或錄音。");
    return match[1];
  }
  const updates = [];
  for (const [index, gift] of gifts.entries()) {
    const slot = calendar.slots[index];
    const content: GiftContent = {
      kind: gift?.type ?? "", title: "", note: gift?.text ?? "", signature: gift?.signature ?? "",
      caption: gift?.caption ?? "", frame: gift?.frame ?? 0, dough: gift?.dough === "巧克力豆" ? "巧克力豆" : "原味",
      image: gift?.type === "photo" ? await mediaId(gift.photo, "photo") : "",
      audio: gift?.type === "bear" ? await mediaId(gift.audio, "audio") : "", theme: "",
      ...(gift?.type === "photo" && gift.photoSource ? { originalImage: await mediaId(gift.photoSource, "photo", true), crop: gift.crop } : {}),
    };
    updates.push({ id: slot.id, date: `2026-12-${19 + index}`, ifVersion: slot.version, content: { version: slot.version, content } });
  }
  return (await request(`/api/calendars/${encodeURIComponent(calendar.id)}/gifts`, "PUT", { updates })).calendar;
}

export async function publishDraft(calendar: SenderView, recipientName: string): Promise<string> {
  const result = await request(`/api/calendars/${encodeURIComponent(calendar.id)}/publish`, "POST", { recipientName });
  return new URL(`/gift/${encodeURIComponent(result.publicKey)}`, window.location.origin).toString();
}
