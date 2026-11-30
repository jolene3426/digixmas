import { upload } from "@vercel/blob/client";
import type { Gift } from "./gifts";

type Media = { id: string; kind: "photo" | "audio"; blob: Blob; sha256: string; uploaded: boolean };
type Submission = { idempotencyKey: string; timezone: string; recipientName: string; gifts: Array<{ id: number; date: string; content: Record<string, unknown> }> };
export type Attempt = { code: string; recipient: string; timezone: string; gifts: Gift[]; media: Map<number, Media>; payload: Submission | null };

const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
export function newAttempt(gifts: (Gift | null)[], recipient: string): Attempt {
  if (gifts.length !== 7 || gifts.some(g => !g) || !recipient.trim()) throw new Error("請完成七份禮物並填寫收件人名字。");
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return { code: Array.from(bytes, n => alphabet[n % alphabet.length]).join(""), recipient: recipient.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, gifts: gifts.map(g => ({ ...g! })), media: new Map(), payload: null };
}

async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 401 ? "登入已過期，請使用原帳號登入並在工作台查看送出狀態。" : "結果尚未確認，請重試或返回工作台查看狀態。");
  return result;
}

async function mediaFor(attempt: Attempt, index: number, data: string | undefined, kind: "photo" | "audio", uploadFile: typeof upload): Promise<string> {
  let entry = attempt.media.get(index);
  if (!entry) {
    if (!data?.startsWith("data:")) throw new Error("找不到照片或錄音，請關閉這次送出後重新選擇。");
    const blob = await (await fetch(data)).blob();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
    entry = { id: crypto.randomUUID().replaceAll("-", ""), kind, blob, sha256: Array.from(digest, n => n.toString(16).padStart(2, "0")).join(""), uploaded: false };
    attempt.media.set(index, entry);
  }
  if (!entry.uploaded) {
    const query = `/api/gift/media?code=${encodeURIComponent(attempt.code)}&id=${encodeURIComponent(entry.id)}`;
    const status = await fetch(query).then(async r => r.ok ? r.json() : null).catch(() => null);
    if (status?.status !== "ready") {
      await uploadFile(`digixmas/${attempt.code}/${entry.id}`, entry.blob, { access: "private", handleUploadUrl: "/api/gift/media/upload", clientPayload: JSON.stringify({ code: attempt.code, id: entry.id, kind: entry.kind, contentType: entry.blob.type, sha256: entry.sha256 }) });
      const checked = await request(query);
      if (checked.status !== "ready") throw new Error("媒體仍在處理，請稍後重試。 ");
    }
    entry.uploaded = true;
  }
  return entry.id;
}

export async function submitAttempt(attempt: Attempt, uploadFile: typeof upload = upload): Promise<string> {
  const registered = await request("/api/gift/submissions", "POST", { idempotencyKey: attempt.code });
  if (registered.status === "succeeded" && !attempt.payload) throw new Error("結果尚未確認，請在工作台查看送出狀態。");
  if (registered.status === "failed") throw new Error("這次送出已關閉，請返回修改後重新送出。");
  if (!attempt.payload) {
    const gifts: Submission["gifts"] = [];
    for (const [index, gift] of attempt.gifts.entries()) {
      let content: Record<string, unknown> = { kind: gift.type };
      if (gift.type === "letter") content = { kind: "letter", note: gift.text, signature: gift.signature, paper: gift.paper ?? 0 };
      if (gift.type === "photo") content = { kind: "photo", image: await mediaFor(attempt, index, gift.photo, "photo", uploadFile), caption: gift.caption ?? "", frame: gift.frame ?? 0 };
      if (gift.type === "bear") content = { kind: "bear", audio: await mediaFor(attempt, index, gift.audio, "audio", uploadFile) };
      if (gift.type === "ginger") content = { kind: "ginger", dough: gift.dough === "巧克力豆" ? "巧克力豆" : "原味" };
      gifts.push({ id: index + 1, date: `2026-12-${19 + index}`, content });
    }
    attempt.payload = { idempotencyKey: attempt.code, timezone: attempt.timezone, recipientName: attempt.recipient, gifts };
  }
  const result = await request("/api/gift/finalize", "POST", attempt.payload);
  if (!result.shareUrl || result.calendarId !== attempt.code) throw new Error("結果尚未確認，請在工作台查看送出狀態。");
  return result.shareUrl;
}

export async function closeAttempt(attempt: Attempt): Promise<"failed" | "succeeded"> {
  const result = await request(`/api/gift/submissions/${encodeURIComponent(attempt.code)}`, "PATCH", { action: "close" });
  if (result.status !== "failed" && result.status !== "succeeded") throw new Error("結果尚未確認，請稍後再試。");
  return result.status;
}
