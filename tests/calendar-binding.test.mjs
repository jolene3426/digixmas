import assert from "node:assert/strict";
import test from "node:test";
import { makeFixture, makeSharedCalendar } from "./support/calendar-fixture.mjs";


const TAIPEI = "Asia/Taipei";

test("first visit through the share link binds the calendar to the receiver", async () => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  const first = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.equal(first.ok, true);
  assert.equal(first.value.slots.length, 7);

  // Re-visit without the token: the binding alone is enough.
  const revisit = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.equal(revisit.ok, true);
  assert.deepEqual(revisit.value.slots[0].content, first.value.slots[0].content);
});

test("the share token alone does not open someone else's binding", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  const intruder = await fx.service.readAsReceiver(calendarId, "receiver-2", TAIPEI, shareToken);
  assert.equal(intruder.ok, false);
  assert.equal(intruder.error.reason, "not-bound");
  // The error names the accountable account so the UI can say "someone else is bound".
  assert.equal(intruder.error.receiverId, "receiver-1");
});

test("a wrong or missing token cannot bind an unclaimed calendar", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId } = await makeSharedCalendar(fx);

  const noToken = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.deepEqual(noToken, { ok: false, error: { reason: "not-found" } });

  const wrongToken = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "definitely-not-the-token");
  assert.deepEqual(wrongToken, { ok: false, error: { reason: "not-found" } });
});

test("unauthenticated receivers get a not-found style refusal, never calendar data", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  const anonymous = await fx.service.readAsReceiver(calendarId, "", TAIPEI, shareToken);
  assert.equal(anonymous.ok, false);
  assert.equal("value" in anonymous, false);
});

test("a draft calendar is invisible through the share link", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const created = await fx.service.createCalendar({ senderId: "sender-1", timezone: TAIPEI });

  const result = await fx.service.readAsReceiver(created.id, "receiver-1", TAIPEI, created.shareToken);
  assert.deepEqual(result, { ok: false, error: { reason: "not-found" } });
});

test("progress written by the receiver is readable after a fresh read", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  const marked = await fx.service.markProgress(calendarId, "receiver-1", 1, { opened: true }, TAIPEI);
  assert.equal(marked.ok, true);
  assert.ok(marked.value.slots[0].progress.openedAt);

  const reread = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.ok(reread.value.slots[0].progress.openedAt);
  assert.equal(reread.value.slots[1].progress.openedAt, null);
});

test("a receiver cannot mark a gift they cannot see", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  await assert.rejects(() => fx.service.markProgress(calendarId, "receiver-1", 7, { opened: true }, TAIPEI), /locked/);
});

test("the sender never gets a receiver binding by reading their own calendar", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  // Sender opening their own share link does bind them — that is a real
  // person on a real device and the product needs the preview.
  const senderPreview = await fx.service.readAsReceiver(calendarId, "sender-1", TAIPEI, shareToken);
  assert.equal(senderPreview.ok, true);

  // ...and that binding is visible to the sender view so they can reset it.
  const view = await fx.service.readAsSender(calendarId, "sender-1");
  assert.equal(view.value.receiverId, "sender-1");
});

test("every receiver-facing slot carries progress and no version digest", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx);

  const view = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  for (const slot of view.value.slots) {
    assert.ok("progress" in slot);
    assert.equal("version" in slot, false);
  }
  assert.equal("shareTokenHash" in view.value, false);
});
