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
});

test("publishing needs a date on every gift and flips status to shared", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: "Asia/Taipei" });

  await assert.rejects(() => fx.service.publish(created.id, "sender-1"), /missing-date/);

  await fx.service.saveGifts(
    created.id,
    "sender-1",
    created.slots.map((slot, index) => ({ id: slot.id, date: `2026-12-${20 + index}` })),
  );
  const published = await fx.service.publish(created.id, "sender-1");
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
  assert.deepEqual(await fx.service.publish(created.id, "intruder"), { ok: false, error: { reason: "not-owner" } });
  assert.deepEqual(await fx.service.resetReceiverBinding(created.id, "intruder"), { ok: false, error: { reason: "not-owner" } });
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
