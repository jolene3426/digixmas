import { upload } from "@vercel/blob/client";
import type { Gift } from "./gifts";

type Media = { id: string; kind: "photo" | "audio"; blob: Blob; sha256: string; uploaded: boolean };
type Submission = { idempotencyKey: string; timezone: string; recipientName: string; language: string; gifts: Array<{ id: number; date: string; content: Record<string, unknown> }> };
export type Attempt = { code: string; recipient: string; timezone: string; language: string; gifts: Gift[]; media: Map<number, Media>; payload: Submission | null };
export type SubmissionErrorKind = "connection" | "login" | "media" | "recording" | "rejected" | "closed" | "missing-media" | "unconfirmed" | "other";
export class SubmissionError extends Error {
  kind: SubmissionErrorKind;
  constructor(kind: SubmissionErrorKind, message: string, options?: ErrorOptions) { super(message, options); this.kind = kind; }
}

const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
export function newAttempt(gifts: (Gift | null)[], recipient: string, language = "zh"): Attempt {
  if (gifts.length !== 7 || gifts.some(g => !g) || !recipient.trim()) throw new Error("請完成七份禮物並填寫收件人名字。");
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return { code: Array.from(bytes, n => alphabet[n % alphabet.length]).join(""), recipient: recipient.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: language === "en" ? "en" : "zh", gifts: gifts.map(g => ({ ...g! })), media: new Map(), payload: null };
}

async function request(path: string, method = "GET", body?: unknown) {
  let response: Response;
  try { response = await fetch(path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (error) { throw new SubmissionError("connection", "Request failed", { cause: error }); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const kind = response.status === 401 ? "login" : result.error === "media-not-ready" ? "media" : result.error === "recording-too-long" ? "recording" : ["submission-closed", "submission-expired"].includes(result.error) ? "closed" : response.status >= 500 ? "connection" : "other";
    throw new SubmissionError(kind, `Request failed: ${response.status} ${result.error ?? ""}`);
  }
  return result;
}

async function mediaFor(attempt: Attempt, index: number, data: string | undefined, kind: "photo" | "audio", uploadFile: typeof upload): Promise<string> {
  let entry = attempt.media.get(index);
  if (!entry) {
    if (!data?.startsWith("data:")) throw new SubmissionError("missing-media", "Missing photo or recording");
    const blob = await (await fetch(data)).blob();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()));
    entry = { id: crypto.randomUUID().replaceAll("-", ""), kind, blob, sha256: Array.from(digest, n => n.toString(16).padStart(2, "0")).join(""), uploaded: false };
    attempt.media.set(index, entry);
  }
  if (!entry.uploaded) {
    const query = `/api/gift/media?code=${encodeURIComponent(attempt.code)}&id=${encodeURIComponent(entry.id)}`;
    // A 422 means the server already judged these exact bytes: the file is too
    // long, or it can't be uploaded at all. Retrying the same path can't fix
    // that (the blob path is not overwritable), so fail immediately and let the
    // UI ask for a fresh recording/photo instead of looping into "unconfirmed".
    const probe = await fetch(query).catch(() => null);
    if (probe?.status === 422) {
      const body = await probe.json().catch(() => ({}));
      throw body.error === "recording-too-long"
        ? new SubmissionError("recording", "Recording is too long")
        : new SubmissionError("rejected", `Media rejected: ${body.error ?? "unknown"}`);
    }
    const status = probe?.ok ? await probe.json().catch(() => null) : null;
    if (status?.status !== "ready") {
      await uploadFile(`digixmas/${attempt.code}/${entry.id}`, entry.blob, { access: "private", handleUploadUrl: "/api/gift/media/upload", clientPayload: JSON.stringify({ code: attempt.code, id: entry.id, kind: entry.kind, contentType: entry.blob.type, sha256: entry.sha256 }) });
      const checked = await request(query);
      if (checked.status !== "ready") throw new SubmissionError("media", "Media is not ready");
    }
    entry.uploaded = true;
  }
  return entry.id;
}

export async function submitAttempt(attempt: Attempt, uploadFile: typeof upload = upload): Promise<string> {
  const registered = await request("/api/gift/submissions", "POST", { idempotencyKey: attempt.code });
  if (registered.status === "succeeded" && registered.calendarId === attempt.code) return shareLink(attempt.code);
  if (registered.status === "succeeded") throw new SubmissionError("unconfirmed", "Invalid submission status response");
  if (registered.status === "failed") throw new SubmissionError("closed", "Submission is closed");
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
    attempt.payload = { idempotencyKey: attempt.code, timezone: attempt.timezone, recipientName: attempt.recipient, language: attempt.language, gifts };
  }
  try {
    const result = await request("/api/gift/finalize", "POST", attempt.payload);
    if (!result.shareUrl || result.calendarId !== attempt.code) throw new SubmissionError("unconfirmed", "Invalid finalize response");
    return result.shareUrl;
  } catch (error) {
    if (!(error instanceof SubmissionError) || !["connection", "unconfirmed"].includes(error.kind)) throw error;
    console.error("Gift submission could not be confirmed:", error);
    try {
      const status = await request(`/api/gift/submissions/${encodeURIComponent(attempt.code)}`);
      if (status.status === "succeeded" && status.calendarId === attempt.code) return shareLink(attempt.code);
      if (status.status === "failed") throw new SubmissionError("closed", "Submission is closed", { cause: error });
    } catch (statusError) {
      if (statusError instanceof SubmissionError && (statusError.kind === "login" || statusError.kind === "closed")) throw statusError;
      console.error("Gift submission status check failed:", statusError);
    }
    throw new SubmissionError("unconfirmed", "Submission result is not confirmed", { cause: error });
  }
}

function shareLink(code: string): string { return new URL(`/gift/${encodeURIComponent(code)}`, window.location.origin).toString(); }

export async function closeAttempt(attempt: Attempt): Promise<"failed" | "succeeded"> {
  const result = await request(`/api/gift/submissions/${encodeURIComponent(attempt.code)}`, "PATCH", { action: "close" });
  if (result.status !== "failed" && result.status !== "succeeded") throw new Error("結果尚未確認，請稍後再試。");
  return result.status;
}
