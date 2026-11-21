import assert from "node:assert/strict";
import test from "node:test";
import { makeFixture, makeSharedCalendar } from "./support/calendar-fixture.mjs";

const TAIPEI = "Asia/Taipei";

test("the first non-sender binding cannot be reset or replaced", async (t) => {
  const fx = makeFixture({ now: "2026-12-22T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey } = await makeSharedCalendar(fx);
  const initial = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareKey);
  assert.equal(initial.ok, true);
  await assert.rejects(() => fx.service.markProgress(calendarId, "receiver-1", 1, { hanging: true }, TAIPEI), /not-opened/);
  await fx.service.markProgress(calendarId, "receiver-1", 1, { opened: true }, TAIPEI);
  await fx.service.markProgress(calendarId, "receiver-1", 1, { hanging: true }, TAIPEI);
  assert.equal(typeof fx.service.resetReceiverBinding, "undefined");
  const different = await fx.service.readAsReceiver(calendarId, "receiver-2", TAIPEI, shareKey);
  assert.equal(different.ok, false);
  const again = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.ok(again.value.slots[0].progress.openedAt);
  assert.ok(again.value.slots[0].progress.hangingAt);
});
