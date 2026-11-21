import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { CalendarRecord, GiftContent, GiftProgress, GiftSlot } from "./types.ts";
import { StoreConflictError, type CalendarStore, type GiftSnapshot, type GiftWrite } from "./store.ts";

/**
 * SQLite-backed calendar store.
 *
 * Uses the `node:sqlite` driver that ships with Node 22+, so there is no
 * native module to compile and no extra dependency. The schema is defined
 * here rather than in a migration tool because there is exactly one consumer
 * and the shape is small; `SCHEMA_VERSION` guards against silently opening a
 * database written by a different revision.
 */
const SCHEMA_VERSION = 3;

const DDL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_consents (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  receiver_id TEXT NOT NULL,
  consent INTEGER NOT NULL CHECK (consent IN (0,1)),
  PRIMARY KEY (calendar_id, receiver_id)
);

CREATE TABLE IF NOT EXISTS calendars (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  share_token_hash TEXT NOT NULL UNIQUE,
  receiver_id TEXT,
  bound_at TEXT,
  recipient_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft','shared')),
  timezone TEXT NOT NULL,
  receiver_binding_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calendars_by_sender ON calendars (sender_id);

CREATE TABLE IF NOT EXISTS gifts (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  gift_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  gift_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft','scheduled','shared')),
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  audio TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '{}',
  version TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (calendar_id, gift_id)
);

CREATE TABLE IF NOT EXISTS progress (
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  gift_id INTEGER NOT NULL,
  opened_at TEXT,
  hanging_at TEXT,
  PRIMARY KEY (calendar_id, gift_id)
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  calendar_id TEXT NOT NULL REFERENCES calendars (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('photo','audio')),
  mime_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
);
`;

type CalendarRow = {
  id: string;
  sender_id: string;
  share_token_hash: string;
  receiver_id: string | null;
  bound_at: string | null;
  recipient_name: string;
  status: string;
  timezone: string;
  receiver_binding_active: number;
  created_at: string;
  updated_at: string;
};

type GiftRow = {
  gift_id: number;
  label: string;
  gift_date: string | null;
  status: string;
  title: string;
  note: string;
  image: string;
  audio: string;
  theme: string;
  details: string;
  version: string;
};

function toCalendar(row: CalendarRow): CalendarRecord {
  return {
    id: row.id,
    senderId: row.sender_id,
    shareDigest: row.share_token_hash,
    receiverId: row.receiver_id,
    boundAt: row.bound_at,
    recipientName: row.recipient_name,
    status: row.status === "shared" ? "shared" : "draft",
    timezone: row.timezone,
    receiverBindingActive: row.receiver_binding_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toContent(row: GiftRow): GiftContent {
  const details = JSON.parse(row.details) as Pick<GiftContent, "kind" | "signature" | "caption" | "frame" | "dough">;
  return {
    ...details,
    title: row.title,
    note: row.note,
    image: row.image,
    audio: row.audio,
    theme: row.theme,
  };
}

export class SqliteCalendarStore implements CalendarStore {
  readonly #db: DatabaseSync;

  /** HMAC key for share-token lookups. */
  readonly key: string;

  constructor(path: string, key: string) {
    this.key = key;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    const existingTables = this.#db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
    if (existingTables.length) {
      const hasMeta = existingTables.some(table => table.name === "meta");
      const row = hasMeta ? this.#db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined : undefined;
      if (!row || Number(row.value) !== SCHEMA_VERSION) {
        this.#db.close();
        throw new Error(`calendar store schema version ${row?.value ?? "unknown"} does not match ${SCHEMA_VERSION}`);
      }
    }
    this.#db.exec("PRAGMA journal_mode = WAL");
    this.#db.exec("PRAGMA foreign_keys = ON");
    this.#db.exec(DDL);
    const row = this.#db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as
      | { value: string }
      | undefined;
    if (!row) {
      this.#db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
    }
  }

  #transaction<T>(fn: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  async getProfile(userId: string): Promise<string | null> {
    const row = this.#db.prepare("SELECT name FROM profiles WHERE user_id = ?").get(userId) as { name: string } | undefined;
    return row?.name ?? null;
  }

  async createProfile(userId: string, name: string): Promise<string> {
    this.#db.prepare("INSERT INTO profiles (user_id, name) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING").run(userId, name);
    return (await this.getProfile(userId))!;
  }

  async getReminderConsent(calendarId: string, receiverId: string): Promise<boolean> {
    const row = this.#db.prepare("SELECT consent FROM reminder_consents WHERE calendar_id = ? AND receiver_id = ?").get(calendarId, receiverId) as { consent: number } | undefined;
    return row?.consent === 1;
  }

  async setReminderConsent(calendarId: string, receiverId: string, consent: boolean): Promise<void> {
    this.#db.prepare("INSERT INTO reminder_consents (calendar_id, receiver_id, consent) VALUES (?, ?, ?) ON CONFLICT(calendar_id, receiver_id) DO UPDATE SET consent = excluded.consent").run(calendarId, receiverId, consent ? 1 : 0);
  }

  async createCalendar(input: {
    id: string;
    senderId: string;
    shareDigest: string;
    timezone: string;
    createdAt: string;
  }): Promise<void> {
    this.#db
      .prepare(
        `INSERT INTO calendars (id, sender_id, share_token_hash, receiver_id, bound_at, status, timezone, receiver_binding_active, created_at, updated_at)
         VALUES (?, ?, ?, NULL, NULL, 'draft', ?, 1, ?, ?)`,
      )
      .run(input.id, input.senderId, input.shareDigest, input.timezone, input.createdAt, input.createdAt);
  }

  async publishCalendar(calendarId: string, shareDigest: string, recipientName: string, expectedGifts: GiftSnapshot[]): Promise<void> {
    this.#transaction(() => {
      const current = this.#db.prepare("SELECT status FROM calendars WHERE id = ?").get(calendarId) as { status: string } | undefined;
      if (!current || current.status !== "draft") throw new StoreConflictError("locked");
      const actual = this.#db.prepare("SELECT gift_id AS id, label, gift_date AS date, status, version FROM gifts WHERE calendar_id = ? ORDER BY gift_id").all(calendarId) as GiftSnapshot[];
      if (!sameGiftSnapshot(actual, expectedGifts)) throw new StoreConflictError("version-mismatch");
      const updated = this.#db.prepare("UPDATE calendars SET share_token_hash = ?, recipient_name = ?, status = 'shared', updated_at = ? WHERE id = ? AND status = 'draft'")
        .run(shareDigest, recipientName, new Date().toISOString(), calendarId);
      if (Number(updated.changes) !== 1) throw new Error("calendar already published");
      this.#db.prepare("UPDATE gifts SET status = 'shared' WHERE calendar_id = ?").run(calendarId);
    });
  }

  async findCalendar(id: string): Promise<CalendarRecord | null> {
    const row = this.#db.prepare("SELECT * FROM calendars WHERE id = ?").get(id) as CalendarRow | undefined;
    return row ? toCalendar(row) : null;
  }

  async listCalendars(senderId: string): Promise<CalendarRecord[]> {
    const rows = this.#db
      .prepare("SELECT * FROM calendars WHERE sender_id = ? ORDER BY created_at DESC")
      .all(senderId) as CalendarRow[];
    return rows.map(toCalendar);
  }

  async listReceived(receiverId: string): Promise<CalendarRecord[]> {
    const rows = this.#db
      .prepare("SELECT * FROM calendars WHERE receiver_id = ? AND status = 'shared' AND receiver_binding_active = 1 ORDER BY created_at DESC")
      .all(receiverId) as CalendarRow[];
    return rows.map(toCalendar);
  }

  async findCalendarIdByDigest(shareDigest: string): Promise<string | null> {
    const row = this.#db
      .prepare("SELECT id FROM calendars WHERE share_token_hash = ?")
      .get(shareDigest) as { id: string } | undefined;
    return row?.id ?? null;
  }

  async shareDigestExists(shareDigest: string): Promise<boolean> {
    return Boolean(this.#db.prepare("SELECT 1 FROM calendars WHERE share_token_hash = ?").get(shareDigest));
  }

  async putGifts(calendarId: string, slots: GiftWrite[]): Promise<void> {
    this.#transaction(() => {
      const calendar = this.#db.prepare("SELECT status FROM calendars WHERE id = ?").get(calendarId) as { status: string } | undefined;
      if (!calendar || calendar.status !== "draft") throw new StoreConflictError("locked");
      const current = this.#db.prepare("SELECT gift_id AS id, label, gift_date AS date, status, version FROM gifts WHERE calendar_id = ?").all(calendarId) as GiftSnapshot[];
      const byId = new Map(current.map(gift => [gift.id, gift]));
      for (const slot of slots) {
        if (!sameGift(slot.expected, byId.get(slot.id) ?? null)) throw new StoreConflictError("version-mismatch");
      }
      const upsert = this.#db.prepare(
        `INSERT INTO gifts (calendar_id, gift_id, label, gift_date, status, title, note, image, audio, theme, details, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (calendar_id, gift_id) DO UPDATE SET
           label = excluded.label,
           gift_date = excluded.gift_date,
           status = excluded.status,
           title = excluded.title,
           note = excluded.note,
           image = excluded.image,
           audio = excluded.audio,
           theme = excluded.theme,
           details = excluded.details,
           version = excluded.version`,
      );
      for (const slot of slots) {
        upsert.run(
          calendarId,
          slot.id,
          slot.label,
          slot.date,
          slot.status,
          slot.content.title,
          slot.content.note,
          slot.content.image,
          slot.content.audio,
          slot.content.theme,
          JSON.stringify({ kind: slot.content.kind, signature: slot.content.signature, caption: slot.content.caption, frame: slot.content.frame, dough: slot.content.dough, originalImage: slot.content.originalImage, crop: slot.content.crop }),
          slot.version,
        );
      }
      this.#db.prepare("UPDATE calendars SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), calendarId);
    });
  }

  async getGifts(calendarId: string): Promise<Array<Omit<GiftSlot, "date"> & { date: string | null; content: GiftContent; version: string }>> {
    const rows = this.#db
      .prepare("SELECT * FROM gifts WHERE calendar_id = ? ORDER BY gift_id")
      .all(calendarId) as GiftRow[];
    return rows.map((row) => ({
      id: row.gift_id,
      label: row.label,
      date: row.gift_date === null || row.gift_date === "" ? null : row.gift_date,
      status: row.status === "shared" || row.status === "scheduled" ? row.status : "draft",
      content: toContent(row),
      version: row.version,
    }));
  }

  async clearGiftsExcept(calendarId: string, keepIds: number[]): Promise<void> {
    const keep = keepIds.length ? `AND gift_id NOT IN (${keepIds.map(() => "?").join(",")})` : "";
    this.#transaction(() => {
      this.#db
        .prepare(`DELETE FROM gifts WHERE calendar_id = ? ${keep}`)
        .run(calendarId, ...keepIds);
      this.#db.prepare("DELETE FROM progress WHERE calendar_id = ?").run(calendarId);
    });
  }

  async bindReceiver(calendarId: string, receiverId: string, boundAt: string): Promise<void> {
    // The WHERE clause is the concurrency guard: a second bind loses the race
    // and updates nothing, which the service surfaces as a conflict.
    const result = this.#db
      .prepare(
        `UPDATE calendars SET receiver_id = ?, bound_at = ?, receiver_binding_active = 1, updated_at = ?
         WHERE id = ? AND receiver_id IS NULL`,
      )
      .run(receiverId, boundAt, boundAt, calendarId);
    if (Number(result.changes) !== 1) throw new Error("receiver already bound");
  }

  async getProgress(calendarId: string): Promise<Record<string, GiftProgress>> {
    const rows = this.#db
      .prepare("SELECT gift_id, opened_at, hanging_at FROM progress WHERE calendar_id = ?")
      .all(calendarId) as Array<{ gift_id: number; opened_at: string | null; hanging_at: string | null }>;
    const out: Record<string, GiftProgress> = {};
    for (const row of rows) out[String(row.gift_id)] = { openedAt: row.opened_at, hangingAt: row.hanging_at };
    return out;
  }

  async setProgress(calendarId: string, giftId: number, patch: Partial<GiftProgress>): Promise<void> {
    this.#db
      .prepare(
        `INSERT INTO progress (calendar_id, gift_id, opened_at, hanging_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (calendar_id, gift_id) DO UPDATE SET
           opened_at = COALESCE(excluded.opened_at, progress.opened_at),
           hanging_at = COALESCE(excluded.hanging_at, progress.hanging_at)`,
      )
      .run(calendarId, giftId, patch.openedAt ?? null, patch.hangingAt ?? null);
  }

  async putMedia(media: {
    id: string;
    calendarId: string;
    kind: "photo" | "audio";
    mimeType: string;
    bytes: Uint8Array;
    createdAt: string;
  }): Promise<void> {
    this.#db
      .prepare("INSERT INTO media (id, calendar_id, kind, mime_type, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(media.id, media.calendarId, media.kind, media.mimeType, media.bytes, media.createdAt);
  }

  async getMedia(
    id: string,
  ): Promise<{ calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array } | null> {
    const row = this.#db
      .prepare("SELECT calendar_id, kind, mime_type, bytes FROM media WHERE id = ?")
      .get(id) as
      | { calendar_id: string; kind: "photo" | "audio"; mime_type: string; bytes: Uint8Array }
      | undefined;
    if (!row) return null;
    return {
      calendarId: row.calendar_id,
      kind: row.kind,
      mimeType: row.mime_type,
      bytes: row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes),
    };
  }

  async deleteCalendar(id: string): Promise<void> {
    this.#db.prepare("DELETE FROM calendars WHERE id = ?").run(id);
  }

  async close(): Promise<void> {
    this.#db.close();
  }
}

function sameGift(a: GiftSnapshot | null, b: GiftSnapshot | null): boolean {
  return a === null ? b === null : b !== null && a.id === b.id && a.label === b.label && a.date === b.date && a.status === b.status && a.version === b.version;
}

function sameGiftSnapshot(a: GiftSnapshot[], b: GiftSnapshot[]): boolean {
  return a.length === b.length && a.every((gift, index) => sameGift(gift, b[index] ?? null));
}
