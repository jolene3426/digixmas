import { upload } from "@vercel/blob/client";
import type { Gift } from "./gifts";

type Media = { id: string; kind: "photo" | "audio"; blob: Blob; sha256: string; uploaded: boolean };
type Submission = { idempotencyKey: string; timezone: string; recipientName: string; language: string; allowEarlyStart?: boolean; gifts: Array<{ id: number; date: string; content: Record<string, unknown> }> };
export type Attempt = {
  code: string; recipient: string; timezone: string; language: string; allowEarlyStart?: boolean; gifts: Gift[];
  /** Original gift objects, in order, used to tell whether edits invalidate this attempt. */
  sourceGifts: Gift[];
  media: Map<number, Media>; payload: Submission | null;
  preparedGifts: Submission["gifts"] | null;
  preparation: Promise<Submission["gifts"]> | null;
  registration: "none" | "registered" | "missing" | "unknown" | "succeeded" | "failed";
  invalidated: boolean;
  /** A finalize request may have committed even though no result was confirmed. */
  finalizeUncertain: boolean;
  /** A close request may or may not have closed the submission. */
  closeUncertain: boolean;
  closing: Promise<"failed" | "succeeded" | "missing"> | null;
};
export type SubmissionErrorKind = "season-closed" | "connection" | "login" | "name" | "media" | "recording" | "rejected" | "closed" | "missing-media" | "unconfirmed" | "quota" | "not-found" | "other";
export class SubmissionError extends Error {
  kind: SubmissionErrorKind;
  /** True when the server provably never created the submission row, so there
   *  is nothing left to close: the caller can drop the attempt safely. */
  attemptDropped: boolean;
  responseReceived: boolean;
  serverError: unknown;
  constructor(kind: SubmissionErrorKind, message: string, options?: ErrorOptions, attemptDropped = false, responseReceived = false, serverError?: unknown) {
    super(message, options);
    this.kind = kind;
    this.attemptDropped = attemptDropped;
    this.responseReceived = responseReceived;
    this.serverError = serverError;
  }
}

/**
 * 後端錯誤對應到前端要顯示的處理方式。quota-exceeded 必須單獨一類：
 * 它不是暫時失敗，重試也永遠不會成功，唯一的出路是去付款解鎖。之前
 * 它掉進 "other"，工作室只顯示「暫時無法完成送出」，付費入口也從來
 * 沒出現過，使用者只能一直重試。
 */
export function submissionErrorKind(status: number, error: unknown): SubmissionErrorKind {
  if (status === 401) return "login";
  if (error === "season-closed") return "season-closed";
  if (error === "sender-name-required") return "name";
  if (status === 402 || error === "quota-exceeded") return "quota";
  if (error === "media-not-ready") return "media";
  if (error === "recording-too-long") return "recording";
  if (error === "submission-closed" || error === "submission-expired") return "closed";
  if (error === "not-found") return "not-found";
  if (status === 404) return "not-found";
  if (status >= 500) return "connection";
  return "other";
}

/**
 * 建立 Polar Checkout，成功時回傳要跳轉的結帳網址；失敗時說明原因。
 *
 * currency 是本站按鈕上顯示的那個價格對應的幣別（中文介面 NT$88 送 twd、
 * 英文介面 US$2.99 送 usd）：明確送了，結帳金額就跟使用者看到的一致；
 * 沒送時 Polar 依訪客 IP 決定，北京 IP 的中文使用者會被收 US$2.99，
 * 跟按鈕上的 NT$88 對不上。
 */
export async function startPolarCheckout(currency?: "twd" | "usd"): Promise<{ ok: true; url: string } | { ok: false; reason: "season-closed" | "unavailable" | "login" | "failed" }> {
  let response: Response;
  try {
    response = await fetch("/api/payment/checkout", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
  }
  catch { return { ok: false, reason: "failed" }; }
  const result = await response.json().catch(() => ({}));
  if (response.status === 410 && result.error === "season-closed") return { ok: false, reason: "season-closed" };
  if (response.status === 401) return { ok: false, reason: "login" };
  if (response.status === 503) return { ok: false, reason: "unavailable" };
  if (!response.ok || typeof result.url !== "string") return { ok: false, reason: "failed" };
  return { ok: true, url: result.url };
}

const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
export function newAttempt(gifts: (Gift | null)[], recipient = "", language = "zh"): Attempt {
  // Recipient is deliberately optional here: preview pre-upload starts before
  // the sender has necessarily typed a name. submitAttempt enforces it only
  // when finalizing.
  if (gifts.length !== 7 || gifts.some(g => !g)) throw new Error("請完成七份禮物。");
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const sourceGifts = gifts.map(g => g!);
  return {
    code: Array.from(bytes, n => alphabet[n % alphabet.length]).join(""),
    recipient: recipient.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: language === "en" ? "en" : "zh", gifts: sourceGifts.map(g => ({ ...g })),
    sourceGifts, media: new Map(), payload: null, preparedGifts: null, preparation: null,
    registration: "none", invalidated: false, finalizeUncertain: false, closeUncertain: false, closing: null,
  };
}

/** True only for the exact gift objects in the exact order this attempt prepared. */
export function attemptMatchesGifts(attempt: Attempt, gifts: (Gift | null)[]): boolean {
  return gifts.length === attempt.sourceGifts.length && gifts.every((gift, index) => gift === attempt.sourceGifts[index]);
}

/**
 * An attempt may only be dropped after the server proves there is no live
 * submission to duplicate: it was never registered, registration was refused
 * before a row existed, or close/failure is confirmed. A registered,
 * unknown, finalize-uncertain or close-uncertain attempt must be retained.
 */
export function attemptCanDiscard(attempt: Attempt): boolean {
  return !attempt.preparation && !attempt.finalizeUncertain && !attempt.closeUncertain &&
    ["none", "missing", "failed"].includes(attempt.registration);
}

async function request(path: string, method = "GET", body?: unknown) {
  let response: Response;
  try { response = await fetch(path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch (error) { throw new SubmissionError("connection", "Request failed", { cause: error }); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new SubmissionError(submissionErrorKind(response.status, result.error), `Request failed: ${response.status} ${result.error ?? ""}`, undefined, false, true, result.error);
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

async function registerAttempt(attempt: Attempt): Promise<void> {
  if (attempt.registration === "registered" || attempt.registration === "succeeded") return;
  if (attempt.registration === "failed") {
    throw new SubmissionError("closed", "Submission is closed", undefined, true);
  }
  try {
    const registered = await request("/api/gift/submissions", "POST", { idempotencyKey: attempt.code });
    if (registered.status === "succeeded" && registered.calendarId === attempt.code) {
      attempt.registration = "succeeded";
      return;
    }
    if (registered.status === "succeeded") throw new SubmissionError("unconfirmed", "Invalid submission status response");
    if (registered.status === "failed") {
      attempt.registration = "failed";
      attempt.finalizeUncertain = false;
      attempt.closeUncertain = false;
      throw new SubmissionError("closed", "Submission is closed", undefined, true);
    }
    attempt.registration = "registered";
  } catch (error) {
    if (error instanceof SubmissionError && ["quota", "not-found", "login"].includes(error.kind)) {
      // These responses prove this request created no submission row. The
      // attempt code may be reused after payment/login; media has not started.
      attempt.registration = "missing";
      attempt.closeUncertain = false;
      throw new SubmissionError(error.kind, error.message, { cause: error }, true, error.responseReceived, error.serverError);
    }
    if (error instanceof SubmissionError && error.kind === "closed") throw error;
    // A connection/5xx failure may or may not have created the row. Remember
    // that uncertainty so discarding the attempt still tries to close it.
    attempt.registration = "unknown";
    throw error;
  }
}

async function buildPreparedGifts(attempt: Attempt, uploadFile: typeof upload): Promise<Submission["gifts"]> {
  // Upload photos/recordings in parallel: each media item is independent
  // (its own id, blob path and ready check), and serial uploads made the
  // wrap wait the sum of every file. allSettled + rethrowing the first
  // rejection in gift order keeps the previous deterministic error choice;
  // successful entries stay marked uploaded, so a retry resumes instead of
  // re-uploading, exactly as before.
  const settled = await Promise.allSettled(attempt.gifts.map(async (gift, index): Promise<Submission["gifts"][number]> => {
    let content: Record<string, unknown> = { kind: gift.type };
    if (gift.type === "letter") content = { kind: "letter", note: gift.text, signature: gift.signature, paper: gift.paper ?? 0 };
    if (gift.type === "photo") content = { kind: "photo", image: await mediaFor(attempt, index, gift.photo, "photo", uploadFile), caption: gift.caption ?? "", frame: gift.frame ?? 0 };
    if (gift.type === "bear") content = { kind: "bear", audio: await mediaFor(attempt, index, gift.audio, "audio", uploadFile) };
    if (gift.type === "ginger") content = { kind: "ginger", dough: gift.dough === "巧克力豆" ? "巧克力豆" : "原味" };
    return { id: index + 1, date: `2026-12-${19 + index}`, content };
  }));
  const gifts: Submission["gifts"] = [];
  for (const result of settled) {
    if (result.status === "rejected") throw result.reason;
    gifts.push(result.value);
  }
  return gifts;
}

/**
 * Register the submission and upload its media without finalizing it.
 *
 * Preview starts this in the background. Concurrent callers share the exact
 * same promise, and a completed preparation is reused, so confirming the
 * wrap neither registers nor uploads a second time. A failed preparation is
 * cleared, allowing the confirm action (or a later retry) to resume: media
 * entries that already uploaded stay marked ready.
 */
export function prepareAttempt(attempt: Attempt, uploadFile: typeof upload = upload): Promise<Submission["gifts"]> {
  if (attempt.preparedGifts) return Promise.resolve(attempt.preparedGifts);
  if (attempt.preparation) return attempt.preparation;
  if (attempt.invalidated && !attempt.closeUncertain && !attempt.finalizeUncertain) {
    return Promise.reject(new SubmissionError("closed", "Submission attempt was discarded", undefined, attemptCanDiscard(attempt)));
  }
  // Retrying the same attempt after a failed close resumes it; the code and
  // any uploaded media stay attached to the original submission.
  attempt.invalidated = false;
  const work = (async () => {
    await registerAttempt(attempt);
    if (attempt.registration === "succeeded") {
      attempt.preparedGifts = [];
      return attempt.preparedGifts;
    }
    if (attempt.invalidated && !attempt.closeUncertain && !attempt.finalizeUncertain) {
      throw new SubmissionError("closed", "Submission attempt was discarded", undefined, attemptCanDiscard(attempt));
    }
    attempt.preparedGifts = await buildPreparedGifts(attempt, uploadFile);
    return attempt.preparedGifts;
  })();
  attempt.preparation = work;
  const clear = () => { if (attempt.preparation === work) attempt.preparation = null; };
  work.then(clear, clear);
  return work;
}

function registrationSucceeded(attempt: Attempt): boolean {
  return attempt.registration === "succeeded";
}

async function checkAttemptStatus(attempt: Attempt): Promise<"preparing" | "succeeded" | "failed" | "missing"> {
  if (attempt.registration === "succeeded") return "succeeded";
  if (attempt.registration === "failed") return "failed";
  if (attempt.registration === "missing" || attempt.registration === "none") return "missing";
  try {
    const status = await request(`/api/gift/submissions/${encodeURIComponent(attempt.code)}`);
    if (status.status === "succeeded" && status.calendarId === attempt.code) {
      attempt.registration = "succeeded";
      attempt.finalizeUncertain = false;
      attempt.closeUncertain = false;
      return "succeeded";
    }
    if (status.status === "failed") {
      attempt.registration = "failed";
      attempt.finalizeUncertain = false;
      attempt.closeUncertain = false;
      return "failed";
    }
    if (status.status === "preparing") {
      attempt.registration = "registered";
      return "preparing";
    }
    throw new SubmissionError("unconfirmed", "Invalid submission status response");
  } catch (error) {
    if (error instanceof SubmissionError && error.kind === "not-found" && error.responseReceived) {
      attempt.registration = "missing";
      attempt.finalizeUncertain = false;
      attempt.closeUncertain = false;
      return "missing";
    }
    throw error;
  }
}

export async function submitAttempt(attempt: Attempt, uploadFile: typeof upload = upload): Promise<string> {
  if (attempt.registration === "succeeded") return shareLink(attempt.code);
  if (attempt.registration === "failed" || (attempt.registration === "missing" && attempt.payload)) {
    throw new SubmissionError("closed", "Submission is closed", undefined, true);
  }
  // Registration refused for quota/login also records "missing", but no
  // payload exists yet: the same code may register after unlock/login.
  if (attempt.invalidated && !attempt.closeUncertain && !attempt.finalizeUncertain) {
    throw new SubmissionError("closed", "Submission attempt was discarded", undefined, attemptCanDiscard(attempt));
  }
  if (!attempt.payload && !attempt.recipient.trim()) throw new Error("請填寫收件人名字。");

  if (attempt.payload || attempt.finalizeUncertain || attempt.closeUncertain) {
    // A previous finalize may have succeeded while its response was lost, or
    // a close may have failed after that. Always resolve the original code
    // first; never replace it with a fresh attempt while this is uncertain.
    try {
      const status = await checkAttemptStatus(attempt);
      if (status === "succeeded") return shareLink(attempt.code);
      if (status === "failed" || status === "missing") {
        throw new SubmissionError("closed", "Submission is closed", undefined, true);
      }
      // Still preparing: retrying confirm resumes this same attempt. The
      // idempotent finalize below either commits it once or returns the
      // already-created calendar for this code.
      attempt.invalidated = false;
      attempt.closeUncertain = false;
    } catch (error) {
      if (error instanceof SubmissionError && ["login", "closed"].includes(error.kind)) throw error;
      if (attempt.payload) {
        // Status could not be read, but resending the exact idempotent
        // finalize payload for the original code is still safe.
        console.error("Gift submission status check failed:", error);
        attempt.invalidated = false;
        attempt.closeUncertain = false;
      } else {
        throw new SubmissionError("unconfirmed", "Submission result is not confirmed", { cause: error });
      }
    }
  }

  if (!attempt.payload) {
    const joinedPreparation = attempt.preparation;
    try {
      await prepareAttempt(attempt, uploadFile);
    } catch (error) {
      // If confirm joined a background preparation that then hit a transient
      // failure (or quota, which payment may just have lifted), retry once in
      // the foreground. Deterministic media rejections surface immediately.
      const retryable = error instanceof SubmissionError && ["connection", "media", "other", "quota"].includes(error.kind);
      if (!joinedPreparation || !retryable) throw error;
      await prepareAttempt(attempt, uploadFile);
    }
    if (registrationSucceeded(attempt)) return shareLink(attempt.code);
    if (!attempt.preparedGifts) throw new SubmissionError("unconfirmed", "Prepared gifts are missing");
    attempt.payload = {
      idempotencyKey: attempt.code, timezone: attempt.timezone,
      ...(attempt.allowEarlyStart ? { allowEarlyStart: true } : {}),
      recipientName: attempt.recipient.trim(), language: attempt.language,
      gifts: attempt.preparedGifts,
    };
  }
  attempt.finalizeUncertain = true;
  try {
    const result = await request("/api/gift/finalize", "POST", attempt.payload);
    if (!result.shareUrl || result.calendarId !== attempt.code) throw new SubmissionError("unconfirmed", "Invalid finalize response");
    attempt.registration = "succeeded";
    attempt.finalizeUncertain = false;
    attempt.closeUncertain = false;
    return result.shareUrl;
  } catch (error) {
    if (error instanceof SubmissionError && error.responseReceived &&
      (["season-closed", "quota", "login", "closed", "not-found", "other", "rejected", "recording", "missing-media"].includes(error.kind) ||
        error.serverError === "media-not-ready")) {
      // The server answered and did not commit this finalize. The same
      // attempt may be corrected/retried, but it is no longer uncertain.
      attempt.finalizeUncertain = false;
      if (error.kind === "closed") attempt.registration = "failed";
      if (error.kind === "not-found") attempt.registration = "missing";
      throw error;
    }
    if (!(error instanceof SubmissionError) || !["connection", "unconfirmed"].includes(error.kind)) throw error;
    console.error("Gift submission could not be confirmed:", error);
    try {
      const status = await checkAttemptStatus(attempt);
      if (status === "succeeded") return shareLink(attempt.code);
      if (status === "failed" || status === "missing") {
        throw new SubmissionError("closed", "Submission is closed", { cause: error }, true);
      }
    } catch (statusError) {
      if (statusError instanceof SubmissionError && (statusError.kind === "login" || statusError.kind === "closed")) throw statusError;
      console.error("Gift submission status check failed:", statusError);
    }
    // Keep finalizeUncertain set: a preparing status can race an in-flight
    // finalize, so only a later status/close/finalize for this code may
    // resolve it. Callers must not drop or replace this attempt meanwhile.
    throw new SubmissionError("unconfirmed", "Submission result is not confirmed", { cause: error });
  }
}

function shareLink(code: string): string { return new URL(`/gift/${encodeURIComponent(code)}`, window.location.origin).toString(); }

/**
 * Ends an in-progress attempt and reports what the server actually has.
 *
 * `"missing"` means the submission row does not exist -- typically because the
 * first registration was refused for quota before anything was written. There
 * is nothing to close and nothing to duplicate, so the caller can return to
 * editing without any "unconfirmed" state. A connection failure still throws,
 * because then the row may exist and the user must not be told it is safe to
 * start over.
 */
export function closeAttempt(attempt: Attempt): Promise<"failed" | "succeeded" | "missing"> {
  if (attempt.closing) return attempt.closing;
  // Invalidate first so a preparation that has not reached media upload yet
  // stops there. Then wait for any in-flight register/upload to settle before
  // closing, otherwise the close could race ahead of the row it must close.
  attempt.invalidated = true;
  const work = (async (): Promise<"failed" | "succeeded" | "missing"> => {
    await attempt.preparation?.catch(() => undefined);
    if (attempt.registration === "succeeded") return "succeeded";
    if (attempt.registration === "failed") return "failed";
    if (attempt.registration === "none" || attempt.registration === "missing") return "missing";
    let result: { status?: string };
    try {
      result = await request(`/api/gift/submissions/${encodeURIComponent(attempt.code)}`, "PATCH", { action: "close" });
    } catch (error) {
      if (error instanceof SubmissionError && error.kind === "not-found" && error.responseReceived) {
        attempt.registration = "missing";
        attempt.finalizeUncertain = false;
        attempt.closeUncertain = false;
        return "missing";
      }
      // The close may have reached the server, or an earlier finalize may
      // have created the calendar. Retain this exact attempt until a later
      // status, close or idempotent finalize resolves it.
      attempt.closeUncertain = true;
      throw error;
    }
    if (result.status !== "failed" && result.status !== "succeeded") {
      attempt.closeUncertain = true;
      throw new SubmissionError("unconfirmed", "結果尚未確認，請稍後再試。");
    }
    attempt.registration = result.status;
    attempt.finalizeUncertain = false;
    attempt.closeUncertain = false;
    return result.status;
  })();
  attempt.closing = work;
  // A failed close may be retried explicitly; concurrent callers still share
  // the one in-flight close above.
  work.catch(() => { if (attempt.closing === work) attempt.closing = null; });
  return work;
}

/**
 * Resolve an attempt before its code may be replaced. Returns the share link
 * if the original submission actually succeeded, or null only after the
 * server proves it failed, is missing, or was closed successfully. Any
 * uncertain status/close result throws and the caller must retain the attempt.
 */
export async function resolveAttemptForReplacement(attempt: Attempt): Promise<string | null> {
  if (attempt.registration === "succeeded") return shareLink(attempt.code);
  if (attemptCanDiscard(attempt)) return null;
  await attempt.preparation?.catch(() => undefined);
  if (registrationSucceeded(attempt)) return shareLink(attempt.code);
  if (attemptCanDiscard(attempt)) return null;
  try {
    const status = await checkAttemptStatus(attempt);
    if (status === "succeeded") return shareLink(attempt.code);
    if (status === "failed" || status === "missing") return null;
  } catch (error) {
    if (error instanceof SubmissionError && error.kind === "login") throw error;
    throw new SubmissionError("unconfirmed", "Submission result is not confirmed", { cause: error });
  }
  try {
    const result = await closeAttempt(attempt);
    return result === "succeeded" ? shareLink(attempt.code) : null;
  } catch (error) {
    if (error instanceof SubmissionError && error.kind === "login") throw error;
    throw new SubmissionError("unconfirmed", "Submission result is not confirmed", { cause: error });
  }
}
