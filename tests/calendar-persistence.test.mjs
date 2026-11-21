import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { giftContent, makeFixture, makeSharedCalendar, versionFor } from "./support/calendar-fixture.mjs";

test("a new calendar has seven empty draft slots and one share token", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());

  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  assert.equal(created.slots.length, 7);
  assert.deepEqual(
    created.slots.map((slot) => slot.id),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.ok(created.slots.every((slot) => slot.date === "" && slot.status === "draft"));
  assert.ok(created.shareKey.length >= 20);
  assert.equal(created.status, "draft");
  assert.equal(created.timezone, "Asia/Taipei");
});

test("gift content and dates survive closing and re-opening the store", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "digixmas-store-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "calendar.sqlite");

  const first = makeFixture({ path });
  const { calendarId } = await makeSharedCalendar(first);
  await first.close();

  const second = makeFixture({ path });
  t.after(() => second.close());
  const view = await second.service.readAsSender(calendarId, "sender-1");
  assert.equal(view.ok, true);
  assert.equal(view.value.slots[0].date, "2026-12-20");
  assert.equal(view.value.slots[0].content.title, "Day 1");
  assert.equal(view.value.recipientName, "測試收件人");
});

test("a content save is rejected unless it carries the current digest", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  await assert.rejects(
    () =>
      fx.service.saveGifts(created.id, "sender-1", [
        { id: 1, content: { version: "not-the-current-digest", content: giftContent({ title: "x" }) } },
      ]),
    /version-mismatch/,
  );

  const good = await fx.service.saveGifts(created.id, "sender-1", [
    { id: 1, date: "2026-12-20", content: { version: versionFor(created.slots[0].content), content: giftContent({ title: "開場" }) } },
  ]);
  assert.equal(good.ok, true);
  assert.equal(good.value.slots[0].content.title, "開場");
  assert.equal(good.value.slots[0].date, "2026-12-20");
});

test("a stale concurrent save cannot replace a newer edit", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  const original = created.slots[0];
  let release;
  let reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const put = fx.store.putGifts.bind(fx.store);
  let pause = true;
  fx.store.putGifts = async (...args) => {
    if (pause) {
      pause = false;
      reached();
      await blocked;
    }
    return put(...args);
  };

  const staleSave = fx.service.saveGifts(created.id, "sender-1", [{
    id: original.id, date: "2026-12-19", content: { version: original.version, content: giftContent({ title: "stale" }) },
  }]);
  await waiting;
  const newerSave = await fx.service.saveGifts(created.id, "sender-1", [{
    id: original.id, date: "2026-12-20", content: { version: original.version, content: giftContent({ title: "newer" }) },
  }]);
  assert.equal(newerSave.ok, true);
  release();
  await assert.rejects(staleSave, /version-mismatch/);
  const final = await fx.service.readAsSender(created.id, "sender-1");
  assert.equal(final.value.slots[0].date, "2026-12-20");
  assert.equal(final.value.slots[0].content.title, "newer");
});

test("publish rejects if a gift changes after validation but before the publish transaction", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  const initial = await fx.service.saveGifts(created.id, "sender-1", created.slots.map((slot, index) => ({
    id: slot.id, date: `2026-12-${19 + index}`, content: { version: slot.version, content: giftContent({ title: `Day ${slot.id}` }) },
  })));
  let release;
  let reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const publish = fx.store.publishCalendar.bind(fx.store);
  fx.store.publishCalendar = async (...args) => {
    reached();
    await blocked;
    return publish(...args);
  };

  const attempt = fx.service.publish(created.id, "sender-1", "測試收件人");
  await waiting;
  await fx.service.saveGifts(created.id, "sender-1", [{
    id: 1, content: { version: initial.value.slots[0].version, content: giftContent({ title: "edited after validation" }) },
  }]);
  release();
  await assert.rejects(attempt, /version-mismatch/);
  assert.equal((await fx.service.readAsSender(created.id, "sender-1")).value.status, "draft");
});

test("dates must be unique and well-formed", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  await assert.rejects(() => fx.service.saveGifts(created.id, "sender-1", [{ id: 1, date: "2026-02-30" }]), /invalid-date/);
  await assert.rejects(
    () =>
      fx.service.saveGifts(created.id, "sender-1", [
        { id: 1, date: "2026-12-20" },
        { id: 2, date: "2026-12-20" },
      ]),
    /duplicate-date/,
  );
  await assert.rejects(() => fx.service.saveGifts(created.id, "sender-1", [{ id: 8, date: "2026-12-20" }]), /invalid-gift-id/);
  await assert.rejects(() => fx.service.saveGifts(created.id, "sender-1", [{ id: 1, date: "2026-12-19" }, { id: 1, date: "2026-12-20" }]), /invalid-gift-id/);
});

test("publishing needs a date on every gift and flips status to shared", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  await assert.rejects(() => fx.service.publish(created.id, "sender-1", "測試收件人"), /missing-date/);

  await fx.service.saveGifts(
    created.id,
    "sender-1",
    created.slots.map((slot, index) => ({ id: slot.id, date: `2026-12-${19 + index}`, content: { version: slot.version, content: giftContent() } })),
  );
  const published = await fx.service.publish(created.id, "sender-1", "測試收件人");
  assert.equal(published.ok, true);
  if (!published.ok) throw new Error(JSON.stringify(published.error));
  assert.equal(published.value.status, "shared");
  assert.ok(published.value.slots.every((slot) => slot.status === "shared"));
});

test("only the owner can read, edit or publish a calendar", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  assert.deepEqual(await fx.service.readAsSender(created.id, "intruder"), { ok: false, error: { reason: "not-owner" } });
  assert.deepEqual(await fx.service.saveGifts(created.id, "intruder", [{ id: 1, date: "2026-12-20" }]), {
    ok: false,
    error: { reason: "not-owner" },
  });
  assert.deepEqual(await fx.service.publish(created.id, "intruder", "測試收件人"), { ok: false, error: { reason: "not-owner" } });
});

test("an unknown calendar id looks the same to every caller", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  assert.deepEqual(await fx.service.readAsSender("nope", "sender-1"), { ok: false, error: { reason: "not-found" } });
  assert.deepEqual(await fx.service.readAsReceiver("nope", "receiver-1", "token", "Asia/Taipei"), {
    ok: false,
    error: { reason: "not-found" },
  });
});

test("locked gifts and dates cannot be changed, and publishing again preserves the link", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const { calendarId, shareKey } = await makeSharedCalendar(fx);
  await assert.rejects(() => fx.service.saveGifts(calendarId, "sender-1", [{ id: 1, date: "2026-12-19" }]), /locked/);
  const again = await fx.service.publish(calendarId, "sender-1");
  assert.equal(again.value.shareKey, shareKey);
  assert.equal((await fx.service.readAsSender(calendarId, "sender-1")).value.shareKey, shareKey);
});

test("only the seven Christmas dates can be assigned", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  await assert.rejects(() => fx.service.saveGifts(created.id, "sender-1", [{ id: 1, date: "2026-12-26" }]), /invalid-date/);
  await assert.rejects(() => fx.service.saveGifts(created.id, "sender-1", [{ id: 1, date: "2026-12-18" }]), /invalid-date/);
});

test("publishing requires a recipient and seven complete gifts", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  const dates = created.slots.map((slot, index) => ({ id: slot.id, date: `2026-12-${19 + index}` }));
  await fx.service.saveGifts(created.id, "sender-1", dates);
  await assert.rejects(() => fx.service.publish(created.id, "sender-1"), /invalid-recipient/);
  await assert.rejects(() => fx.service.publish(created.id, "sender-1", "測試"), /incomplete-gift/);
  const draft = await fx.service.readAsSender(created.id, "sender-1");
  assert.equal(draft.value.status, "draft");
});

test("a photo or voice gift cannot publish without its own private media", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  const updates = created.slots.map((slot, index) => ({ id: slot.id, date: `2026-12-${19 + index}`, content: { version: slot.version, content: giftContent({ kind: index === 0 ? "bear" : "snow" }) } }));
  await fx.service.saveGifts(created.id, "sender-1", updates);
  await assert.rejects(() => fx.service.publish(created.id, "sender-1", "測試"), /incomplete-gift/);
});

test("publishing rejects using a private original photo as the receiver-visible crop", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });
  const originalImage = await fx.service.storeMedia({ calendarId: created.id, senderId: "sender-1", kind: "photo", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) });
  const updates = created.slots.map((slot, index) => ({
    id: slot.id,
    date: `2026-12-${19 + index}`,
    content: { version: slot.version, content: giftContent(index === 0 ? { kind: "photo", image: originalImage, originalImage } : {}) },
  }));
  await fx.service.saveGifts(created.id, "sender-1", updates);
  await assert.rejects(() => fx.service.publish(created.id, "sender-1", "測試收件人"), /incomplete-gift/);
  assert.equal((await fx.service.readAsSender(created.id, "sender-1")).value.status, "draft");
});
