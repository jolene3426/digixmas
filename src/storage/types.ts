/**
 * Domain types for the persisted calendar.
 *
 * Shapes mirror what the studio prototype already holds in memory
 * (`src/app/studio/gifts.tsx`) so the client can be wired up without a
 * translation layer. Deliberately narrow: only what the server needs to
 * decide access, unlock dates and remember progress.
 */

export type GiftStatus = "draft" | "scheduled" | "shared";

/** What a single gift contains. Never returned before its unlock instant. */
export type GiftContent = {
  kind: "" | "letter" | "photo" | "bear" | "snow" | "ginger";
  title: string;
  note: string;
  signature: string;
  caption: string;
  frame: number;
  paper?: number;
  dough: "原味" | "巧克力豆";
  /** Public asset path or a gated media id. Gated media is never a plain URL. */
  image: string;
  /** Private source used by the sender to re-crop a photo. */
  originalImage?: string;
  crop?: { zoom: number; x: number; y: number };
  /** Gated media id for the sender's recording; not a URL. */
  audio: string;
  theme: string;
};

/** A gift as the calendar stores it, without any content. */
export type GiftSlot = {
  /** 1–7, the position on the calendar. */
  id: number;
  label: string;
  /** Calendar date in `YYYY-MM-DD` — the date the receiver may open it. */
  date: string;
  status: GiftStatus;
};

/** Per-gift receiver progress, owned by the bound receiver. */
export type GiftProgress = {
  openedAt: string | null;
  hangingAt: string | null;
};

export type SenderView = {
  id: string;
  shareKey: string;
  status: "draft" | "shared";
  timezone: string;
  createdAt: string;
  /** Account the receiver share link is bound to, or null while unclaimed. */
  receiverId: string | null;
  recipientName: string;
  slots: Array<GiftSlot & { content: GiftContent; version: string }>;
};

export type ReceiverView = {
  startEarly?: boolean;
  canChooseStart?: boolean;
  id: string;
  status: "draft" | "shared";
  timezone: string;
  createdAt: string;
  recipientName: string;
  /** Share keys are not returned in recipient views. */
  shareKey: string;
  /** Only gifts whose unlock instant has passed carry content. */
  slots: Array<GiftSlot & { content: GiftContent | null; progress: GiftProgress }>;
};

export type GiftCreate = {
  /** Digest of the content as the client last wrote it. */
  version: string;
  content: GiftContent;
};

export type SlotUpdate = {
  /** Gift id (`1`–`7`). */
  id: number;
  label?: string;
  /** `YYYY-MM-DD`, or `null` to clear the date. */
  date?: string | null;
  status?: GiftStatus;
  content?: GiftCreate;
  /**
   * The version the editor last saw. Rejects the write when someone else has
   * changed the gift in the meantime, instead of silently overwriting them.
   */
  ifVersion?: string;
};

export type MediaKind = "photo" | "audio";

export type CalendarRecord = {
  id: string;
  senderId: string;
  /** HMAC of the share token; the token itself is never stored. */
  shareDigest: string;
  receiverId: string | null;
  boundAt: string | null;
  recipientName: string;
  status: "draft" | "shared";
  /** IANA zone the sender scheduled in; used to validate dates. */
  timezone: string;
  /** Whether receiver access is enabled. */
  receiverBindingActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AccessFailure =
  | { reason: "not-found" }
  | { reason: "sender-preview" }
  | { reason: "not-owner" }
  | { reason: "not-bound" }
  | { reason: "not-authenticated" }
  | { reason: "binding-disabled" }
  | { reason: "missing-date" };
