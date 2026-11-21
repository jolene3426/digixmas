import { neon } from "@neondatabase/serverless";
import { Buffer } from "node:buffer";
import type { CalendarRecord, GiftContent, GiftProgress, GiftSlot } from "./types.ts";
import { StoreConflictError, type CalendarStore, type GiftSnapshot, type GiftWrite } from "./store.ts";

type SqlRow = Record<string, unknown>;
type Statement = { text: string; values: unknown[] };
type QueryClient = {
  query(text: string, values?: unknown[]): Promise<SqlRow[]>;
  transaction(statements: Statement[]): Promise<SqlRow[][]>;
};

type CalendarRow = {
  id: string; sender_id: string; share_token_hash: string; receiver_id: string | null;
  bound_at: string | null; recipient_name: string; status: string; timezone: string;
  receiver_binding_active: boolean | number; created_at: string; updated_at: string;
};
type GiftRow = {
  gift_id: number; label: string; gift_date: string | null; status: string; title: string;
  note: string; image: string; audio: string; theme: string; details: string | Record<string, unknown>; version: string;
};

function toCalendar(row: CalendarRow): CalendarRecord {
  return {
    id: row.id, senderId: row.sender_id, shareDigest: row.share_token_hash,
    receiverId: row.receiver_id, boundAt: row.bound_at, recipientName: row.recipient_name,
    status: row.status === "shared" ? "shared" : "draft", timezone: row.timezone,
    receiverBindingActive: row.receiver_binding_active === true || row.receiver_binding_active === 1,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function toContent(row: GiftRow): GiftContent {
  const details = typeof row.details === "string" ? JSON.parse(row.details) as Partial<GiftContent> : row.details as Partial<GiftContent>;
  return { ...details, title: row.title, note: row.note, image: row.image, audio: row.audio, theme: row.theme } as GiftContent;
}

/** Postgres adapter for the existing schema. It never creates or migrates tables. */
export class PostgresCalendarStore implements CalendarStore {
  readonly key: string;
  readonly #client: QueryClient;

  constructor(connectionString: string, key: string, client?: QueryClient) {
    this.key = key;
    if (client) this.#client = client;
    else {
      const sql = neon(connectionString);
      this.#client = {
      query: (text, values) => sql.query(text, values) as Promise<SqlRow[]>,
      transaction: statements => sql.transaction(tx => statements.map(s => tx.query(s.text, s.values))) as Promise<SqlRow[][]>,
      };
    }
  }

  async getProfile(userId: string): Promise<string | null> {
    const [row] = await this.#client.query("SELECT name FROM profiles WHERE user_id = $1", [userId]);
    return row ? String(row.name) : null;
  }

  async createProfile(userId: string, name: string): Promise<string> {
    await this.#client.query("INSERT INTO profiles (user_id, name) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING", [userId, name]);
    const profile = await this.getProfile(userId);
    if (profile === null) throw new Error("profile creation failed");
    return profile;
  }

  async getReminderConsent(calendarId: string, receiverId: string): Promise<boolean> {
    const [row] = await this.#client.query("SELECT consent FROM reminder_consents WHERE calendar_id = $1 AND receiver_id = $2", [calendarId, receiverId]);
    return row?.consent === true || row?.consent === 1;
  }

  async setReminderConsent(calendarId: string, receiverId: string, consent: boolean): Promise<void> {
    await this.#client.query("INSERT INTO reminder_consents (calendar_id, receiver_id, consent) VALUES ($1, $2, $3) ON CONFLICT (calendar_id, receiver_id) DO UPDATE SET consent = EXCLUDED.consent", [calendarId, receiverId, consent]);
  }

  async createCalendar(input: { id: string; senderId: string; shareDigest: string; timezone: string; createdAt: string }): Promise<void> {
    await this.#client.query("INSERT INTO calendars (id, sender_id, share_token_hash, receiver_id, bound_at, status, timezone, receiver_binding_active, created_at, updated_at) VALUES ($1, $2, $3, NULL, NULL, 'draft', $4, TRUE, $5, $5)", [input.id, input.senderId, input.shareDigest, input.timezone, input.createdAt]);
  }

  async publishCalendar(calendarId: string, shareDigest: string, recipientName: string, expectedGifts: GiftSnapshot[]): Promise<void> {
    const expected = JSON.stringify(expectedGifts);
    const now = new Date().toISOString();
    try {
      await this.#client.transaction([
        { text: "SELECT id FROM calendars WHERE id = $1 AND status = 'draft' FOR UPDATE", values: [calendarId] },
        { text: `SELECT 1 / ((EXISTS (
          SELECT 1 FROM calendars c WHERE c.id = $1 AND c.status = 'draft'
            AND (SELECT count(*) FROM gifts WHERE calendar_id = $1) = jsonb_array_length($2::jsonb)
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS e(id integer, label text, date text, status text, version text)
              LEFT JOIN gifts g ON g.calendar_id = $1 AND g.gift_id = e.id
              WHERE g.gift_id IS NULL OR g.label IS DISTINCT FROM e.label OR g.gift_date IS DISTINCT FROM e.date
                OR g.status IS DISTINCT FROM e.status OR g.version IS DISTINCT FROM e.version
            )
        ))::int) AS valid`, values: [calendarId, expected] },
        { text: "UPDATE calendars SET share_token_hash = $1, recipient_name = $2, status = 'shared', updated_at = $3 WHERE id = $4 AND status = 'draft'", values: [shareDigest, recipientName, now, calendarId] },
        { text: "UPDATE gifts SET status = 'shared' WHERE calendar_id = $1", values: [calendarId] },
      ]);
    } catch (error) {
      await this.#raiseConflictIfGuardFailed(error, calendarId);
    }
  }

  async findCalendar(id: string): Promise<CalendarRecord | null> {
    const [row] = await this.#client.query("SELECT * FROM calendars WHERE id = $1", [id]) as unknown as CalendarRow[];
    return row ? toCalendar(row) : null;
  }

  async listCalendars(senderId: string): Promise<CalendarRecord[]> {
    const rows = await this.#client.query("SELECT * FROM calendars WHERE sender_id = $1 ORDER BY created_at DESC", [senderId]) as unknown as CalendarRow[];
    return rows.map(toCalendar);
  }

  async listReceived(receiverId: string): Promise<CalendarRecord[]> {
    const rows = await this.#client.query("SELECT * FROM calendars WHERE receiver_id = $1 AND status = 'shared' AND receiver_binding_active = TRUE ORDER BY created_at DESC", [receiverId]) as unknown as CalendarRow[];
    return rows.map(toCalendar);
  }

  async shareDigestExists(shareDigest: string): Promise<boolean> {
    return (await this.#client.query("SELECT 1 FROM calendars WHERE share_token_hash = $1 LIMIT 1", [shareDigest])).length > 0;
  }

  async findCalendarIdByDigest(shareDigest: string): Promise<string | null> {
    const [row] = await this.#client.query("SELECT id FROM calendars WHERE share_token_hash = $1", [shareDigest]);
    return row ? String(row.id) : null;
  }

  async putGifts(calendarId: string, slots: GiftWrite[]): Promise<void> {
    const now = new Date().toISOString();
    const expected = JSON.stringify(slots.map(slot => slot.expected ? { ...slot.expected, date: slot.expected.date } : { id: slot.id, label: null, date: null, status: null, version: null }));
    const statements: Statement[] = [
      { text: "SELECT id FROM calendars WHERE id = $1 AND status = 'draft' FOR UPDATE", values: [calendarId] },
      { text: `SELECT 1 / ((EXISTS (
        SELECT 1 FROM calendars c WHERE c.id = $1 AND c.status = 'draft'
          AND NOT EXISTS (
            SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS e(id integer, label text, date text, status text, version text)
            LEFT JOIN gifts g ON g.calendar_id = $1 AND g.gift_id = e.id
            WHERE (e.label IS NULL AND g.gift_id IS NOT NULL)
              OR (e.label IS NOT NULL AND (g.gift_id IS NULL OR g.label IS DISTINCT FROM e.label OR g.gift_date IS DISTINCT FROM e.date
                OR g.status IS DISTINCT FROM e.status OR g.version IS DISTINCT FROM e.version))
          )
      ))::int) AS valid`, values: [calendarId, expected] },
      ...slots.map(slot => ({
      text: `INSERT INTO gifts (calendar_id, gift_id, label, gift_date, status, title, note, image, audio, theme, details, version)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (calendar_id, gift_id) DO UPDATE SET label=EXCLUDED.label, gift_date=EXCLUDED.gift_date, status=EXCLUDED.status, title=EXCLUDED.title, note=EXCLUDED.note, image=EXCLUDED.image, audio=EXCLUDED.audio, theme=EXCLUDED.theme, details=EXCLUDED.details, version=EXCLUDED.version`,
      values: [calendarId, slot.id, slot.label, slot.date, slot.status, slot.content.title, slot.content.note, slot.content.image, slot.content.audio, slot.content.theme, JSON.stringify({ kind: slot.content.kind, signature: slot.content.signature, caption: slot.content.caption, frame: slot.content.frame, dough: slot.content.dough, originalImage: slot.content.originalImage, crop: slot.content.crop }), slot.version],
      })),
      { text: "UPDATE calendars SET updated_at = $1 WHERE id = $2 AND status = 'draft'", values: [now, calendarId] },
    ];
    try {
      await this.#client.transaction(statements);
    } catch (error) {
      await this.#raiseConflictIfGuardFailed(error, calendarId);
    }
  }

  async getGifts(calendarId: string): Promise<Array<Omit<GiftSlot, "date"> & { date: string | null; content: GiftContent; version: string }>> {
    const rows = await this.#client.query("SELECT * FROM gifts WHERE calendar_id = $1 ORDER BY gift_id", [calendarId]) as unknown as GiftRow[];
    return rows.map(row => ({ id: row.gift_id, label: row.label, date: row.gift_date || null, status: row.status === "shared" || row.status === "scheduled" ? row.status : "draft", content: toContent(row), version: row.version }));
  }

  async clearGiftsExcept(calendarId: string, keepIds: number[]): Promise<void> {
    const statements: Statement[] = [keepIds.length
      ? { text: `DELETE FROM gifts WHERE calendar_id = $1 AND gift_id <> ALL($2::int[])`, values: [calendarId, keepIds] }
      : { text: "DELETE FROM gifts WHERE calendar_id = $1", values: [calendarId] },
    { text: "DELETE FROM progress WHERE calendar_id = $1", values: [calendarId] }];
    await this.#client.transaction(statements);
  }

  async bindReceiver(calendarId: string, receiverId: string, boundAt: string): Promise<void> {
    const rows = await this.#client.query("UPDATE calendars SET receiver_id = $1, bound_at = $2, receiver_binding_active = TRUE, updated_at = $2 WHERE id = $3 AND receiver_id IS NULL RETURNING id", [receiverId, boundAt, calendarId]);
    if (rows.length !== 1) throw new Error("receiver already bound");
  }

  async getProgress(calendarId: string): Promise<Record<string, GiftProgress>> {
    const rows = await this.#client.query("SELECT gift_id, opened_at, hanging_at FROM progress WHERE calendar_id = $1", [calendarId]);
    return Object.fromEntries(rows.map(row => [String(row.gift_id), { openedAt: row.opened_at as string | null, hangingAt: row.hanging_at as string | null }]));
  }

  async setProgress(calendarId: string, giftId: number, patch: Partial<GiftProgress>): Promise<void> {
    const rows = await this.#client.query(`INSERT INTO progress (calendar_id, gift_id, opened_at, hanging_at)
      SELECT $1, $2, $3, $4 WHERE EXISTS (SELECT 1 FROM gifts WHERE calendar_id = $1 AND gift_id = $2)
      ON CONFLICT (calendar_id, gift_id) DO UPDATE SET opened_at = COALESCE(EXCLUDED.opened_at, progress.opened_at), hanging_at = COALESCE(EXCLUDED.hanging_at, progress.hanging_at)
      RETURNING gift_id`, [calendarId, giftId, patch.openedAt ?? null, patch.hangingAt ?? null]);
    if (!rows.length) throw new Error("unknown gift id");
  }

  async putMedia(media: { id: string; calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array; createdAt: string }): Promise<void> {
    await this.#client.query("INSERT INTO media (id, calendar_id, kind, mime_type, bytes, created_at) VALUES ($1,$2,$3,$4,decode($5, 'base64'),$6)", [media.id, media.calendarId, media.kind, media.mimeType, Buffer.from(media.bytes).toString("base64"), media.createdAt]);
  }

  async getMedia(id: string): Promise<{ calendarId: string; kind: "photo" | "audio"; mimeType: string; bytes: Uint8Array } | null> {
    const [row] = await this.#client.query("SELECT calendar_id, kind, mime_type, encode(bytes, 'base64') AS bytes_base64 FROM media WHERE id = $1", [id]);
    if (!row) return null;
    return { calendarId: String(row.calendar_id), kind: row.kind as "photo" | "audio", mimeType: String(row.mime_type), bytes: Uint8Array.from(Buffer.from(String(row.bytes_base64), "base64")) };
  }

  async deleteCalendar(id: string): Promise<void> { await this.#client.query("DELETE FROM calendars WHERE id = $1", [id]); }
  async close(): Promise<void> {}

  async #raiseConflictIfGuardFailed(error: unknown, calendarId: string): Promise<never> {
    if (!(error instanceof Error) || !error.message.toLowerCase().includes("division by zero")) throw error;
    const [calendar] = await this.#client.query("SELECT status FROM calendars WHERE id = $1", [calendarId]);
    throw new StoreConflictError(calendar?.status !== "draft" ? "locked" : "version-mismatch");
  }
}
