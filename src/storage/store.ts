import type { CalendarRecord, GiftContent, GiftProgress, GiftSlot, SenderView, ReceiverView } from "./types.ts";

export type GiftSnapshot = { id: number; label: string; date: string | null; status: GiftSlot["status"]; version: string };
export type GiftWrite = GiftSnapshot & { content: GiftContent; expected: GiftSnapshot | null };

export class StoreConflictError extends Error {
  readonly code: "locked" | "version-mismatch";

  constructor(code: "locked" | "version-mismatch") {
    super(code);
    this.name = "StoreConflictError";
    this.code = code;
  }
}

/**
 * The persistence contract the app talks to.
 *
 * Every method takes the caller's identity explicitly — there is no ambient
 * "current user", so a wrong identity in a caller cannot silently widen
 * access. Storage never decides authorisation; `calendar-service.ts` does.
 * Storage does refuse to write content against an unknown gift id.
 */
export interface CalendarStore {
  /** HMAC key for share-token digests. Never sent to a client. */
  readonly key: string;

  getProfile(userId: string): Promise<string | null>;
  createProfile(userId: string, name: string): Promise<string>;

  getReminderConsent(calendarId: string, receiverId: string): Promise<boolean>;
  setReminderConsent(calendarId: string, receiverId: string, consent: boolean): Promise<void>;

  createCalendar(input: {
    id: string;
    senderId: string;
    shareDigest: string;
    timezone: string;
    createdAt: string;
  }): Promise<void>;

  /** Replaces the stored digest. The plaintext token never reaches storage. */
  publishCalendar(calendarId: string, shareDigest: string, recipientName: string, expectedGifts: GiftSnapshot[]): Promise<void>;

  findCalendar(id: string): Promise<CalendarRecord | null>;

  /** Every calendar the sender owns, newest first. */
  listCalendars(senderId: string): Promise<CalendarRecord[]>;

  /** Calendars permanently bound to this recipient. */
  listReceived(receiverId: string): Promise<CalendarRecord[]>;

  /** True when one of the sender's calendars already has this token. */
  shareDigestExists(shareDigest: string): Promise<boolean>;

  /** The calendar behind a share link, or null when the token is unknown. */
  findCalendarIdByDigest(shareDigest: string): Promise<string | null>;

  /**
   * Replaces the whole gift set in one transaction. Gifts not present in
   * `slots` keep their previous date, label and content — the service only
   * sends the rows it means to change.
   */
  putGifts(
    calendarId: string,
    slots: GiftWrite[],
  ): Promise<void>;

  getGifts(calendarId: string): Promise<Array<Omit<GiftSlot, "date"> & { date: string | null; content: GiftContent; version: string }>>;

  /** Replaces the gifts that are omitted from `slots` with an empty draft. */
  clearGiftsExcept(calendarId: string, keepIds: number[]): Promise<void>;

  /** Binds the receiver. Fails if a receiver is already bound. */
  bindReceiver(calendarId: string, receiverId: string, boundAt: string): Promise<void>;

  getProgress(calendarId: string): Promise<Record<string, GiftProgress>>;

  setProgress(calendarId: string, giftId: number, patch: Partial<GiftProgress>): Promise<void>;

  putMedia(media: { id: string; calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array; createdAt: string }): Promise<void>;

  getMedia(id: string): Promise<{ calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array } | null>;

  /** Deletes a calendar with its gifts, progress and media. Used by tests. */
  deleteCalendar(id: string): Promise<void>;

  close(): Promise<void>;
}

export type { CalendarRecord, GiftContent, GiftProgress, GiftSlot, SenderView, ReceiverView };
