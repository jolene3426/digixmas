import { createHmac } from "node:crypto";
import { CalendarService } from "../../src/storage/calendar-service.ts";
import { SqliteCalendarStore } from "../../src/storage/sqlite-store.ts";

/** Fixed key so tests never depend on a real AUTH_SECRET. */
export const TEST_KEY = "test-only-key-not-a-real-secret";

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/** Same digest the server computes, so a test can chain edits like a client would. */
export function versionFor(content) {
  return createHmac("sha256", TEST_KEY).update(canonical(content)).digest("base64url");
}

export function giftContent(patch = {}) {
  return { kind: "snow", title: "", note: "", signature: "", caption: "", frame: 0, dough: "原味", image: "", audio: "", theme: "", ...patch };
}

/**
 * Builds an isolated calendar service with a controllable clock. `path`
 * defaults to `:memory:`; pass a temp file path when a test needs to prove the
 * data survives closing and reopening the store.
 */
export function makeFixture({ now = "2026-12-01T12:00:00.000Z", path = ":memory:" } = {}) {
  const store = new SqliteCalendarStore(path, TEST_KEY);
  let current = new Date(now);
  const service = new CalendarService({ store, key: TEST_KEY, clock: () => current });
  return {
    store,
    service,
    path,
    setNow(iso) {
      current = new Date(iso);
    },
    async close() {
      await store.close();
    },
  };
}

/**
 * Creates a fully scheduled, published calendar owned by `senderId` with one
 * gift per date, returning what a test needs to act as either party.
 */
export async function makeSharedCalendar(
  fixture,
  {
    senderId = "sender-1",
    timezone = "Asia/Taipei",
    dates = ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-19"],
    titlePrefix = "Day",
    beforePublish,
  } = {},
) {
  const created = await fixture.service.createCalendar({ senderId, timezone });
  const updates = created.slots.map((slot, index) => {
    const body = giftContent({ title: `${titlePrefix} ${slot.id}`, note: `note ${slot.id}` });
    return { id: slot.id, date: dates[index], content: { version: slot.version, content: body } };
  });
  const saved = await fixture.service.saveGifts(created.id, senderId, updates);
  if (!saved.ok) throw new Error(`fixture save failed: ${JSON.stringify(saved.error)}`);
  if (beforePublish) await beforePublish(created.id, fixture.service);
  const published = await fixture.service.publish(created.id, senderId, "測試收件人");
  if (!published.ok) throw new Error(`fixture publish failed: ${JSON.stringify(published.error)}`);
  return { calendarId: created.id, shareKey: published.value.shareKey, view: published.value };
}
