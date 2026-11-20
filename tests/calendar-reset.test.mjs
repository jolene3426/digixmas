import assert from "node:assert/strict";
import test from "node:test";
import { makeFixture, makeSharedCalendar } from "./support/calendar-fixture.mjs";

const TAIPEI = "Asia/Taipei";

test("reset clears the binding and every progress row but keeps gifts and dates", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  const before = await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, shareToken);
  assert.equal(before.ok, true);
  await fx.service.markProgress(calendarId, "wrong-account", 1, { opened: true, hanging: true }, TAIPEI);
  await fx.service.markProgress(calendarId, "wrong-account", 2, { opened: true }, TAIPEI);

  const senderBefore = await fx.service.readAsSender(calendarId, "sender-1");
  assert.equal(senderBefore.value.receiverId, "wrong-account");

  const reset = await fx.service.resetReceiverBinding(calendarId, "sender-1");
  assert.equal(reset.ok, true);
  assert.equal(reset.value.receiverId, null);
  assert.equal(reset.value.status, "shared", "the calendar stays shared after a reset");
  assert.deepEqual(
    reset.value.slots.map((slot) => [slot.id, slot.date, slot.content.title]),
    senderBefore.value.slots.map((slot) => [slot.id, slot.date, slot.content.title]),
    "gift content and dates must be untouched",
  );
});

test("the old account loses access immediately after a reset", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, shareToken);
  await fx.service.resetReceiverBinding(calendarId, "sender-1");

  // Visits without the token are refused outright.
  assert.deepEqual(await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, ""), {
    ok: false,
    error: { reason: "not-found" },
  });
  // The token still exists, so the *same link* re-binds — but to whoever
  // opens it next, which is what makes the share link reusable.
  const rebound = await fx.service.readAsReceiver(calendarId, "right-account", TAIPEI, shareToken);
  assert.equal(rebound.ok, true);
  const wrongAgain = await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, shareToken);
  assert.equal(wrongAgain.ok, false);
  assert.equal(wrongAgain.error.reason, "not-bound");
  assert.equal(wrongAgain.error.receiverId, "right-account");
});

test("progress starts empty for the newly bound account", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, shareToken);
  await fx.service.markProgress(calendarId, "wrong-account", 1, { opened: true }, TAIPEI);
  await fx.service.resetReceiverBinding(calendarId, "sender-1");

  const view = await fx.service.readAsReceiver(calendarId, "right-account", TAIPEI, shareToken);
  assert.ok(view.value.slots.every((slot) => slot.progress.openedAt === null && slot.progress.hangingAt === null));
});

test("the share token is unchanged by a reset, so the original link still works", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "wrong-account", TAIPEI, shareToken);
  await fx.service.resetReceiverBinding(calendarId, "sender-1");

  const other = await fx.service.readAsReceiver(calendarId, "right-account", TAIPEI, shareToken);
  assert.equal(other.ok, true, "the exact same token must still open the calendar");
});

test("only the sender may reset; the receiver and strangers are refused", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  assert.deepEqual(await fx.service.resetReceiverBinding(calendarId, "receiver-1"), { ok: false, error: { reason: "not-owner" } });
  assert.deepEqual(await fx.service.resetReceiverBinding(calendarId, "stranger"), { ok: false, error: { reason: "not-owner" } });
  assert.deepEqual(await fx.service.resetReceiverBinding("no-such-calendar", "sender-1"), {
    ok: false,
    error: { reason: "not-found" },
  });

  const stillBound = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.equal(stillBound.ok, true, "a refused reset must not unbind anyone");
});

test("resetting twice is idempotent", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  const first = await fx.service.resetReceiverBinding(calendarId, "sender-1");
  const second = await fx.service.resetReceiverBinding(calendarId, "sender-1");
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.value.receiverId, null);
  assert.deepEqual(second.value.slots, first.value.slots);
});

test("re-binding to the same account keeps its progress", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  await fx.service.markProgress(calendarId, "receiver-1", 1, { opened: true }, TAIPEI);

  const again = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.ok(again.value.slots[0].progress.openedAt, "a repeat visit must not wipe progress");
});

test("a draft calendar keeps its binding through publish", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: TAIPEI });
  await fx.service.saveGifts(
    created.id,
    "sender-1",
    created.slots.map((slot, index) => ({ id: slot.id, date: `2026-12-${20 + index}` })),
  );
  const published = await fx.service.publish(created.id, "sender-1");
  const view = await fx.service.readAsReceiver(created.id, "receiver-1", TAIPEI, published.value.shareKey);
  assert.equal(view.ok, true);
  assert.equal(view.value.slots.length, 7);
});
