import { isValidTimeZone } from "./progress";

export type GiftContent = { kind: "" | "letter" | "photo" | "bear" | "snow" | "ginger"; title: string; note: string; signature: string; caption: string; frame: number; paper?: number; dough: "原味" | "巧克力豆"; image: string; audio: string; theme: string };

export type FinalizeIssue = { giftId: number | null; field: string; code: string };
export type FinalizeGift = { id: number; date: string; content: GiftContent };
export type FinalizeData = { allowEarlyStart?: boolean; idempotencyKey: string; timezone: string; recipientName: string; language: string; gifts: FinalizeGift[] };
export type FinalizeValidation = { ok: true; value: FinalizeData } | { ok: false; issues: FinalizeIssue[] };

const GIFT_CODE = /^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/;
const MEDIA_ID = /^[A-Za-z0-9_-]{16,128}$/;
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const length = (value: string) => Array.from(value).length;

/** Validate a final submission without storing or truncating any content. */
export function validateFinalize(input: unknown): FinalizeValidation {
  const issues: FinalizeIssue[] = [];
  const issue = (giftId: number | null, field: string, code: string) => issues.push({ giftId, field, code });
  if (!object(input)) return { ok: false, issues: [{ giftId: null, field: "body", code: "invalid" }] };
  for (const key of Object.keys(input)) if (!["idempotencyKey", "timezone", "recipientName", "language", "allowEarlyStart", "gifts"].includes(key)) issue(null, "body", "unknown-field");
  const key = typeof input.idempotencyKey === "string" ? input.idempotencyKey : "";
  const timezone = typeof input.timezone === "string" ? input.timezone : "";
  if (input.allowEarlyStart !== undefined && typeof input.allowEarlyStart !== "boolean") issue(null, "body", "invalid");
  const recipientName = typeof input.recipientName === "string" ? input.recipientName.trim() : "";
  // Optional: older clients omit it and fall back to Chinese.
  const language = input.language === "en" ? "en" : "zh";
  if (!GIFT_CODE.test(key)) issue(null, "idempotencyKey", "invalid");
  if (!isValidTimeZone(timezone)) issue(null, "timezone", "invalid");
  if (!recipientName || length(recipientName) > 80) issue(null, "recipientName", "invalid");
  if (!Array.isArray(input.gifts) || input.gifts.length !== 7) {
    issue(null, "gifts", "expected-seven");
    return { ok: false, issues };
  }

  const gifts: FinalizeGift[] = [];
  const seen = new Set<number>();
  for (const raw of input.gifts) {
    if (!object(raw) || !Number.isInteger(raw.id) || (raw.id as number) < 1 || (raw.id as number) > 7) {
      issue(null, "id", "invalid");
      continue;
    }
    const id = raw.id as number;
    if (seen.has(id)) issue(id, "id", "duplicate");
    seen.add(id);
    for (const field of Object.keys(raw)) if (!["id", "date", "content"].includes(field)) issue(id, "gift", "unknown-field");
    const date = `2026-12-${18 + id}`;
    if (raw.date !== date) issue(id, "date", "invalid");
    if (!object(raw.content)) { issue(id, "content", "invalid"); continue; }
    const c = raw.content;
    const kind = typeof c.kind === "string" ? c.kind : "";
    const allowed: Record<string, string[]> = {
      letter: ["kind", "note", "signature", "paper", "theme"],
      photo: ["kind", "image", "caption", "frame", "theme"],
      bear: ["kind", "audio", "theme"],
      snow: ["kind", "theme"],
      ginger: ["kind", "dough", "theme"],
    };
    if (!Object.hasOwn(allowed, kind)) { issue(id, "kind", "invalid"); continue; }
    for (const field of Object.keys(c)) {
      if (!allowed[kind].includes(field) && !(["image", "audio"].includes(field) && c[field] === "")) issue(id, "content", "unknown-field");
    }
    const text = (field: string, max: number, required = false): string => {
      const value = c[field] === undefined && !required ? "" : c[field];
      if (typeof value !== "string" || length(value) > max || (required && !value.trim())) { issue(id, field, "invalid"); return ""; }
      return value;
    };
    const note = kind === "letter" ? text("note", 250, true) : "";
    const signature = kind === "letter" ? text("signature", 10) : "";
    const caption = kind === "photo" ? text("caption", 100) : "";
    const theme = text("theme", 100);
    const image = kind === "photo" ? text("image", 128, true) : "";
    const audio = kind === "bear" ? text("audio", 128, true) : "";
    if (kind === "photo" && image && !MEDIA_ID.test(image)) issue(id, "image", "invalid");
    if (kind === "bear" && audio && !MEDIA_ID.test(audio)) issue(id, "audio", "invalid");
    const frame = kind === "photo" ? (c.frame === undefined ? 0 : c.frame) : 0;
    if (!Number.isInteger(frame) || (frame as number) < 0 || (frame as number) > 3) issue(id, "frame", "invalid");
    const paper = kind === "letter" ? c.paper : undefined;
    if (paper !== undefined && (!Number.isInteger(paper) || (paper as number) < 0 || (paper as number) > 3)) issue(id, "paper", "invalid");
    if (kind === "ginger" && c.dough !== "原味" && c.dough !== "巧克力豆") issue(id, "dough", "invalid");
    gifts.push({ id, date, content: { kind: kind as GiftContent["kind"], title: "", note, signature, caption, frame: typeof frame === "number" ? frame : 0, dough: c.dough === "巧克力豆" ? "巧克力豆" : "原味", image, audio, theme, ...(typeof paper === "number" ? { paper } : {}) } });
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: { ...(input.allowEarlyStart === true ? { allowEarlyStart: true } : {}), idempotencyKey: key.toLowerCase(), timezone, recipientName, language, gifts: gifts.sort((a, b) => a.id - b.id) } };
}
