import type { CalendarRecord, GiftContent, GiftProgress, GiftSlot, SenderView, ReceiverView } from "./types.ts";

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

  createCalendar(input: {
    id: string;
    senderId: string;
    shareDigest: string;
    timezone: string;
    createdAt: string;
  }): Promise<void>;

  /** Replaces the stored digest. The plaintext token never reaches storage. */
  setShareDigest(calendarId: string, shareDigest: string): Promise<void>;

  findCalendar(id: string): Promise<CalendarRecord | null>;

  /** Every calendar the sender owns, newest first. */
  listCalendars(senderId: string): Promise<CalendarRecord[]>;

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
    slots: Array<{ id: number; label: string; date: string | null; status: GiftSlot["status"]; content: GiftContent; version?: string }>,
  ): Promise<void>;

  getGifts(calendarId: string): Promise<Array<Omit<GiftSlot, "date"> & { date: string | null; content: GiftContent; version: string }>>;

  /** Replaces the gifts that are omitted from `slots` with an empty draft. */
  clearGiftsExcept(calendarId: string, keepIds: number[]): Promise<void>;

  setStatus(calendarId: string, status: CalendarRecord["status"]): Promise<void>;

  /** Binds the receiver. Fails if a receiver is already bound. */
  bindReceiver(calendarId: string, receiverId: string, boundAt: string): Promise<void>;

  /**
   * Clears the binding, the progress rows and re-opens binding. Gift rows and
   * the share token hash are untouched.
   */
  resetBinding(calendarId: string): Promise<void>;

  getProgress(calendarId: string): Promise<Record<string, GiftProgress>>;

  setProgress(calendarId: string, giftId: number, patch: Partial<GiftProgress>): Promise<void>;

  /** Drops every opened/hanging mark for the calendar. Used by a rebind. */
  clearProgress(calendarId: string): Promise<void>;

  putMedia(media: { id: string; calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array; createdAt: string }): Promise<void>;

  getMedia(id: string): Promise<{ calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array } | null>;

  /** Deletes a calendar with its gifts, progress and media. Used by tests. */
  deleteCalendar(id: string): Promise<void>;

  close(): Promise<void>;
}

export type { CalendarRecord, GiftContent, GiftProgress, GiftSlot, SenderView, ReceiverView };
