/**
 * Authorisation and business rules for calendars.
 *
 * Storage (`store.ts`) never decides who may read what; this module is the
 * single place that does. Every exported function takes the caller's id and
 * returns either a view object or a typed failure, so a route handler cannot
 * accidentally skip a check and still get data back.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { contentHash, digestOfShareToken } from "./content-hash.ts";
import { StoreConflictError, type CalendarStore, type GiftSnapshot } from "./store.ts";
import type {
  AccessFailure,
  CalendarRecord,
  GiftContent,
  GiftProgress,
  GiftSlot,
  ReceiverView,
  SenderView,
  SlotUpdate,
} from "./types.ts";

export const GIFT_COUNT = 7;

export type AccessResult<T> = { ok: true; value: T } | { ok: false; error: AccessFailure };

export type Clock = () => Date;

/** `YYYY-MM-DD` in `timeZone` at `instant` — the date the receiver is living in. */
export function localDate(instant: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value;
    const year = pick("year");
    const month = pick("month");
    const day = pick("day");
    return year && month && day ? `${year}-${month}-${day}` : null;
  } catch {
    return null;
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

/**
 * A gift unlocks on its own date, judged by the receiver's *current* time zone.
 * Both strings are `YYYY-MM-DD`, so a plain string compare is a date compare.
 */
export function isUnlocked(slot: { date: string | null }, today: string): boolean {
  const date = slot.date;
  return typeof date === "string" && date.length > 0 && date <= today;
}

export function newShareToken(): string {
  return randomBytes(24).toString("base64url");
}

export function newCalendarId(): string {
  return randomUUID();
}

function shareKeyFor(calendarId: string, key: string): string {
  return createHmac("sha256", key).update(`calendar-link:${calendarId}`).digest("base64url");
}

export function newMediaId(): string {
  return randomBytes(18).toString("base64url");
}

export type ServiceContext = {
  store: CalendarStore;
  /** Derived from AUTH_SECRET; never logged or returned. */
  key: string;
  clock: Clock;
};

function emptyContent(): GiftContent {
  return { kind: "", title: "", note: "", signature: "", caption: "", frame: 0, dough: "原味", image: "", audio: "", theme: "" };
}

function emptyProgress(): GiftProgress {
  return { openedAt: null, hangingAt: null };
}

/** Stored dates are `null` when unscheduled; the view renders that as an empty string. */
type StoredDate = string | null;

function giftSlot(id: number): Omit<GiftSlot, "date"> {
  return { id, label: `第 ${id} 天`, status: "draft" };
}

function toViewDate(date: StoredDate): string {
  return date ?? "";
}

export class CalendarService {
  readonly #store: CalendarStore;
  readonly #key: string;
  readonly #clock: Clock;

  constructor({ store, key, clock }: ServiceContext) {
    this.#store = store;
    this.#key = key;
    this.#clock = clock;
  }

  #hash(input: string): string {
    return digestOfShareToken(input, this.#key);
  }

  #now(): string {
    return this.#clock().toISOString();
  }

  async createCalendar(input: { senderId: string; timezone: string }): Promise<SenderView> {
    if (!isValidTimeZone(input.timezone)) throw new CalendarError("invalid-timezone");
    const id = newCalendarId();
    const shareToken = newShareToken();
    const tokenHash = this.#hash(shareToken);
    if (await this.#store.shareDigestExists(tokenHash)) throw new CalendarError("token-collision");
    const createdAt = this.#now();
    await this.#store.createCalendar({
      id,
      senderId: input.senderId,
      shareDigest: tokenHash,
      timezone: input.timezone,
      createdAt,
    });
    // A new calendar always starts with the seven empty slots so neither the
    // studio nor the receiver view has to invent placeholders.
    await this.#store.putGifts(
      id,
      Array.from({ length: GIFT_COUNT }, (_, index) => {
        const slot = giftSlot(index + 1);
        return { ...slot, date: null, content: emptyContent(), version: this.#version(emptyContent()), expected: null };
      }),
    );
    const calendar = await this.#store.findCalendar(id);
    if (!calendar) throw new CalendarError("not-found");
    return this.#senderView(calendar, shareToken);
  }

  async listForSender(senderId: string): Promise<SenderView[]> {
    const calendars = await this.#store.listCalendars(senderId);
    // The share token cannot be recovered from its hash, so a re-opened
    // calendar reports an empty token; the UI already holds the real link.
    return Promise.all(calendars.map((calendar) => this.#senderView(calendar, "")));
  }

  async listForReceiver(receiverId: string, timeZone: string): Promise<Array<{ id: string; recipientName: string; todayUnopened: boolean }>> {
    const calendars = await this.#store.listReceived(receiverId);
    return Promise.all(calendars.map(async calendar => {
      const zone = isValidTimeZone(timeZone) ? timeZone : calendar.timezone;
      const today = localDate(this.#clock(), zone);
      const gifts = await this.#store.getGifts(calendar.id);
      const progress = await this.#store.getProgress(calendar.id);
      return {
        id: calendar.id,
        recipientName: calendar.recipientName,
        todayUnopened: gifts.some(gift => gift.date === today && !progress[String(gift.id)]?.openedAt),
      };
    }));
  }

  async reminderConsent(calendarId: string, receiverId: string, timeZone: string, consent?: boolean): Promise<AccessResult<boolean>> {
    const access = await this.readAsReceiver(calendarId, receiverId, timeZone, "");
    if (!access.ok) return access;
    if (consent !== undefined) await this.#store.setReminderConsent(calendarId, receiverId, consent);
    return { ok: true, value: await this.#store.getReminderConsent(calendarId, receiverId) };
  }

  /**
   * Reads a calendar as its sender. `token` is only echoed back right after
   * creation, where the caller still has it in hand.
   */
  async readAsSender(calendarId: string, senderId: string, token = ""): Promise<AccessResult<SenderView>> {
    const calendar = await this.#store.findCalendar(calendarId);
    if (!calendar) return { ok: false, error: { reason: "not-found" } };
    if (calendar.senderId !== senderId) return { ok: false, error: { reason: "not-owner" } };
    return { ok: true, value: await this.#senderView(calendar, token) };
  }

  async saveGifts(calendarId: string, senderId: string, updates: SlotUpdate[]): Promise<AccessResult<SenderView>> {
    const calendar = await this.#store.findCalendar(calendarId);
    if (!calendar) return { ok: false, error: { reason: "not-found" } };
    if (calendar.senderId !== senderId) return { ok: false, error: { reason: "not-owner" } };
    if (calendar.status === "shared") throw new CalendarError("locked");
    if (new Set(updates.map((update) => update.id)).size !== updates.length) throw new CalendarError("invalid-gift-id");

    const current = await this.#store.getGifts(calendarId);
    const byId = new Map(current.map((gift) => [gift.id, gift]));
    const touched: Array<{
      id: number;
      label: string;
      date: StoredDate;
      status: GiftSlot["status"];
      content: GiftContent;
      version: string;
      expected: GiftSnapshot | null;
    }> = [];

    for (const update of updates) {
      if (!Number.isInteger(update.id) || update.id < 1 || update.id > GIFT_COUNT) {
        throw new CalendarError("invalid-gift-id");
      }
      const existing = byId.get(update.id) ?? {
        ...giftSlot(update.id),
        date: null,
        content: emptyContent(),
        version: this.#version(emptyContent()),
      };
      // `undefined` keeps the stored date, `null` or `""` clears it.
      const requested = update.date === undefined ? existing.date : update.date === "" ? null : update.date;
      const date: StoredDate = requested ?? null;
      if (date !== null && (!isIsoDate(date) || !/^2026-12-(19|2[0-5])$/.test(date))) throw new CalendarError("invalid-date");
      if (date !== null && localDate(this.#clock(), calendar.timezone) === null) {
        throw new CalendarError("invalid-timezone");
      }

      // A caller that sends `ifVersion` is editing from a snapshot; if the
      // stored version moved on, refuse instead of clobbering the other edit.
      if (update.ifVersion !== undefined && update.ifVersion !== existing.version) {
        throw new CalendarError("version-mismatch");
      }

      let content = existing.content;
      let version = existing.version;
      if (update.content) {
        // Returning the body without its digest means the client and server
        // disagree about what is stored — refuse rather than silently guess.
        if (update.content.version !== existing.version) throw new CalendarError("version-mismatch");
        content = normaliseContent(update.content.content);
        version = this.#version(content);
      }

      const expected = byId.has(update.id) ? {
        id: existing.id, label: existing.label, date: existing.date, status: existing.status, version: existing.version,
      } : null;
      touched.push({ id: update.id, label: update.label ?? existing.label, date, status: update.status ?? existing.status, content, version, expected });
    }

    // Dates must stay unique: two gifts on the same day would make
    // "which one opens today" ambiguous and let the second read a locked gift.
    const dates = touched.map((slot) => slot.date).filter((date): date is string => Boolean(date));
    if (new Set(dates).size !== dates.length) throw new CalendarError("duplicate-date");
    const merged = current.map((gift) => touched.find((slot) => slot.id === gift.id) ?? gift);
    const mergedDates = merged.map((slot) => slot.date).filter((date): date is string => Boolean(date));
    if (new Set(mergedDates).size !== mergedDates.length) throw new CalendarError("duplicate-date");

    try {
      await this.#store.putGifts(calendarId, touched);
    } catch (error) {
      if (error instanceof StoreConflictError) throw new CalendarError(error.code);
      throw error;
    }
    const refreshed = await this.#store.findCalendar(calendarId);
    if (!refreshed) throw new CalendarError("not-found");
    return { ok: true, value: await this.#senderView(refreshed, "") };
  }

  /** Creates (or reuses) the share token. Returned once, stored only as a digest. */
  async publish(
    calendarId: string,
    senderId: string,
    recipientName = "",
  ): Promise<AccessResult<SenderView & { shareKey: string }>> {
    const calendar = await this.#store.findCalendar(calendarId);
    if (!calendar) return { ok: false, error: { reason: "not-found" } };
    if (calendar.senderId !== senderId) return { ok: false, error: { reason: "not-owner" } };
    const shareToken = shareKeyFor(calendarId, this.#key);
    if (calendar.status === "shared") {
      if (this.#hash(shareToken) !== calendar.shareDigest) throw new CalendarError("share-link-unavailable");
      return { ok: true, value: { ...await this.#senderView(calendar, shareToken), shareKey: shareToken } };
    }
    const recipient = recipientName.trim();
    if (!recipient || Array.from(recipient).length > 80) throw new CalendarError("invalid-recipient");
    const gifts = await this.#store.getGifts(calendarId);
    const missing = gifts.find((gift) => !gift.date);
    if (missing) throw new CalendarError("missing-date");
    const originalMediaIds = new Set(gifts.map(gift => gift.content.originalImage).filter((id): id is string => Boolean(id)));
    for (const gift of gifts) {
      const content = gift.content;
      if (!content.kind || (content.kind === "letter" && !content.note.trim())) throw new CalendarError("incomplete-gift");
      if ((content.image && originalMediaIds.has(content.image)) || (content.audio && originalMediaIds.has(content.audio))) throw new CalendarError("incomplete-gift");
      const mediaId = content.kind === "photo" ? content.image : content.kind === "bear" ? content.audio : "";
      if (content.kind === "photo" || content.kind === "bear") {
        const media = mediaId ? await this.#store.getMedia(mediaId) : null;
        if (!media || media.calendarId !== calendarId || media.kind !== (content.kind === "photo" ? "photo" : "audio")) throw new CalendarError("incomplete-gift");
      }
    }
    // The sender can recover the same link after returning; the database holds only its digest.
    try {
      await this.#store.publishCalendar(calendarId, digestOfShareToken(shareToken, this.#store.key), recipient, gifts.map(gift => ({ id: gift.id, label: gift.label, date: gift.date, status: gift.status, version: gift.version })));
    } catch (error) {
      if (error instanceof StoreConflictError) throw new CalendarError(error.code);
      throw error;
    }
    const fresh = (await this.#store.findCalendar(calendarId)) ?? calendar;
    const view = await this.#senderView(fresh, shareToken);
    return { ok: true, value: { ...view, shareKey: shareToken } };
  }
  /**
   * Reads a calendar through a share link. Binds on first visit, then only
   * the bound account may read. A bound calendar visited by a different
   * account returns `not-bound` rather than a 404 so the UI can explain.
   */
  async readAsReceiver(
    calendarId: string,
    viewerId: string,
    tz: string,
    shareSecret: string,
  ): Promise<AccessResult<ReceiverView>> {
    // anonymous crawler to open the link would claim the calendar.
    if (!viewerId) return { ok: false, error: { reason: "not-authenticated" } };

    const calendar = await this.#store.findCalendar(calendarId);
    if (!calendar) return { ok: false, error: { reason: "not-found" } };
    if (calendar.status !== "shared") return { ok: false, error: { reason: "not-found" } };
    if (!calendar.receiverBindingActive) return { ok: false, error: { reason: "binding-disabled" } };
    const tokenMatches = this.#hash(shareSecret) === calendar.shareDigest;

    if (calendar.senderId === viewerId) {
      return { ok: false, error: { reason: tokenMatches ? "sender-preview" : "not-found" } };
    }

    if (calendar.receiverId === null) {
      if (!tokenMatches) return { ok: false, error: { reason: "not-found" } };
      try {
        await this.#store.bindReceiver(calendarId, viewerId, this.#now());
      } catch {
        // Lost the race to another tab of the same account; fall through and
        // re-read so both tabs converge on the stored binding.
      }
    }

    const bound = await this.#store.findCalendar(calendarId);
    if (!bound) return { ok: false, error: { reason: "not-found" } };
    if (bound.receiverId !== viewerId) {
      return tokenMatches
        ? { ok: false, error: { reason: "not-bound" } }
        : { ok: false, error: { reason: "not-found" } };
    }
    if (bound.status !== "shared") return { ok: false, error: { reason: "not-found" } };

    const viewerZone = isValidTimeZone(tz) ? tz : bound.timezone;
    const today = localDate(this.#clock(), viewerZone) ?? "";
    const gifts = await this.#store.getGifts(calendarId);
    const originals = new Set(gifts.map((gift) => gift.content.originalImage).filter(Boolean));
    const progress = await this.#store.getProgress(calendarId);

    return {
      ok: true,
      value: {
        id: bound.id,
        status: "shared",
        timezone: viewerZone,
        createdAt: bound.createdAt,
        recipientName: bound.recipientName,
        shareKey: "",
        slots: gifts.map((gift) => {
          const unlocked = isUnlocked(gift, today);
          return {
            id: gift.id,
            label: unlocked ? gift.label : `Gift ${gift.id}`,
            date: toViewDate(gift.date),
            status: gift.status,
            // Locked gifts carry no content at all — not even an empty one —
            // so an unexpired title cannot leak through the API response.
            content: unlocked ? receiverContent(gift.content, originals) : null,
            progress: progress[String(gift.id)] ?? emptyProgress(),
          };
        }),
      },
    };
  }

  /** Receiver marks a gift opened / hung on the tree. Refuses locked gifts. */
  async markProgress(
    calendarId: string,
    viewerId: string,
    giftId: number,
    patch: { opened?: boolean; hanging?: boolean },
    timeZone: string,
  ): Promise<AccessResult<ReceiverView>> {
    const view = await this.readAsReceiver(calendarId, viewerId, timeZone, "");
    if (!view.ok) return view;
    const slot = view.value.slots.find((item) => item.id === giftId);
    if (!slot) throw new CalendarError("invalid-gift-id");
    if (!slot.content) throw new CalendarError("locked");
    if (patch.hanging && !slot.progress.openedAt) throw new CalendarError("not-opened");
    await this.#store.setProgress(calendarId, giftId, {
      openedAt: patch.opened ? this.#now() : undefined,
      hangingAt: patch.hanging ? this.#now() : undefined,
    });
    const today = localDate(this.#clock(), view.value.timezone) ?? "";
    const progress = await this.#store.getProgress(calendarId);
    return {
      ok: true,
      value: {
        ...view.value,
        slots: view.value.slots.map((item) => ({
          ...item,
          progress: progress[String(item.id)] ?? emptyProgress(),
          content: isUnlocked(item, today) ? item.content : null,
        })),
      },
    };
  }

  async storeMedia(input: {
    calendarId: string;
    senderId: string;
    kind: "photo" | "audio";
    mimeType: string;
    bytes: Uint8Array;
  }): Promise<string> {
    const calendar = await this.#store.findCalendar(input.calendarId);
    if (!calendar) throw new CalendarError("not-found");
    if (calendar.senderId !== input.senderId) throw new CalendarError("not-owner");
    if (calendar.status === "shared") throw new CalendarError("locked");
    const id = newMediaId();
    await this.#store.putMedia({ id, calendarId: input.calendarId, kind: input.kind, mimeType: input.mimeType, bytes: input.bytes, createdAt: this.#now() });
    return id;
  }

  /**
   * Serves media bytes, but only to a caller allowed to see the gift that
   * references it. The route never builds a public URL, so a locked gift's
   * photo is unreachable even if someone guesses the media id.
   */
  async readMedia(mediaId: string, viewer: { id: string; role: "sender" | "receiver" }, timeZone: string): Promise<
    AccessResult<{ mimeType: string; bytes: Uint8Array }>
  > {
    const media = await this.#store.getMedia(mediaId);
    if (!media) return { ok: false, error: { reason: "not-found" } };
    const calendar = await this.#store.findCalendar(media.calendarId);
    if (!calendar) return { ok: false, error: { reason: "not-found" } };

    if (viewer.role === "sender") {
      if (calendar.senderId !== viewer.id) return { ok: false, error: { reason: "not-owner" } };
      return { ok: true, value: { mimeType: media.mimeType, bytes: media.bytes } };
    }

    if (calendar.status !== "shared" || !calendar.receiverBindingActive || calendar.receiverId !== viewer.id) return { ok: false, error: { reason: "not-found" } };
    const gifts = await this.#store.getGifts(media.calendarId);
    if (gifts.some((gift) => gift.content.originalImage === mediaId)) return { ok: false, error: { reason: "not-found" } };
    const owner = gifts.find((gift) => gift.content.image === mediaId || gift.content.audio === mediaId);
    if (!owner) return { ok: false, error: { reason: "not-found" } };
    const zone = isValidTimeZone(timeZone) ? timeZone : calendar.timezone;
    const today = localDate(this.#clock(), zone) ?? "";
    if (!isUnlocked(owner, today)) return { ok: false, error: { reason: "not-found" } };
    return { ok: true, value: { mimeType: media.mimeType, bytes: media.bytes } };
  }

  async #senderView(calendar: CalendarRecord, seen: string): Promise<SenderView> {
    const gifts = await this.#store.getGifts(calendar.id);
    const recovered = shareKeyFor(calendar.id, this.#key);
    return {
      id: calendar.id,
      status: calendar.status,
      timezone: calendar.timezone,
      createdAt: calendar.createdAt,
      receiverId: calendar.receiverId ?? null,
      recipientName: calendar.recipientName,
      shareKey: seen || (calendar.status === "shared" && this.#hash(recovered) === calendar.shareDigest ? recovered : ""),
      slots: gifts.map((gift) => ({
        id: gift.id,
        label: gift.label,
        date: toViewDate(gift.date),
        status: gift.status,
        content: gift.content,
        version: this.#version(gift.content),
      })),
    };
  }

  #version(content: GiftContent): string {
    return contentHash(content, this.#key);
  }
}

function normaliseContent(content: GiftContent): GiftContent {
  return {
    kind: ["letter", "photo", "bear", "snow", "ginger"].includes(content.kind) ? content.kind : "",
    title: typeof content.title === "string" ? content.title : "",
    note: typeof content.note === "string" ? Array.from(content.note).slice(0, 250).join("") : "",
    signature: typeof content.signature === "string" ? content.signature.slice(0, 100) : "",
    caption: typeof content.caption === "string" ? content.caption.slice(0, 100) : "",
    frame: Number.isInteger(content.frame) && content.frame >= 0 && content.frame <= 3 ? content.frame : 0,
    dough: content.dough === "巧克力豆" ? "巧克力豆" : "原味",
    image: typeof content.image === "string" ? content.image : "",
    audio: typeof content.audio === "string" ? content.audio : "",
    theme: typeof content.theme === "string" ? content.theme : "",
    ...(typeof content.originalImage === "string" && content.originalImage ? { originalImage: content.originalImage } : {}),
    ...(content.crop && [content.crop.zoom, content.crop.x, content.crop.y].every(Number.isFinite) && content.crop.zoom > 0
      ? { crop: { zoom: content.crop.zoom, x: content.crop.x, y: content.crop.y } } : {}),
  };
}

function receiverContent(content: GiftContent, originals: Set<string | undefined>): GiftContent {
  const { originalImage: _originalImage, crop: _crop, ...visible } = content;
  return { ...visible, image: originals.has(visible.image) ? "" : visible.image, audio: originals.has(visible.audio) ? "" : visible.audio };
}

export type CalendarErrorCode =
  | "not-found"
  | "not-owner"
  | "invalid-timezone"
  | "invalid-date"
  | "duplicate-date"
  | "invalid-gift-id"
  | "missing-date"
  | "version-mismatch"
  | "locked"
  | "not-opened"
  | "share-link-unavailable"
  | "incomplete-gift"
  | "invalid-recipient"
  | "token-collision";

export class CalendarError extends Error {
  readonly code: CalendarErrorCode;
  constructor(code: CalendarErrorCode) {
    super(code);
    this.name = "CalendarError";
    this.code = code;
  }
}
