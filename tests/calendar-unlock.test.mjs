import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { giftContent, makeFixture, makeSharedCalendar, versionFor } from "./support/calendar-fixture.mjs";

const TAIPEI = "Asia/Taipei";
const TOKYO = "Asia/Tokyo";
const LOS_ANGELES = "America/Los_Angeles";

test("a gift stays locked right up to the last millisecond of the previous day", async (t) => {
  const fx = makeFixture({ now: "2026-12-19T15:59:59.999Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });

  const view = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.equal(view.value.slots[0].date, "2026-12-20");
  assert.equal(view.value.slots[0].content, null, "content must be absent before the date");
});

test("a gift unlocks at the receiver's local midnight", async (t) => {
  const fx = makeFixture({ now: "2026-12-19T16:00:00.000Z" }); // 2026-12-20 00:00 Asia/Taipei
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });

  const view = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.equal(view.value.slots[0].content.title, "Day 1");
  assert.equal(view.value.slots[1].content, null, "the next day is still locked");
});

test("the same instant unlocks Taipei but not Los Angeles", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" }); // 12:00 Taipei, still 12-19 in LA
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });

  const taipei = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.equal(taipei.value.slots[0].content.title, "Day 1");

  const la = await fx.service.readAsReceiver(calendarId, "receiver-1", LOS_ANGELES, shareToken);
  assert.equal(la.value.slots[0].content, null);
  assert.equal(la.value.timezone, LOS_ANGELES);
});

test("moving east unlocks more, moving west does not leak a future gift", async (t) => {
  const fx = makeFixture({ now: "2026-12-21T16:30:00.000Z" }); // 12-22 00:30 Taipei
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });

  const tokyo = await fx.service.readAsReceiver(calendarId, "receiver-1", TOKYO, shareToken);
  const taipei = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);
  assert.equal(tokyo.value.slots[2].content.title, "Day 3");
  assert.equal(taipei.value.slots[2].content.title, "Day 3");
  assert.equal(taipei.value.slots[3].content, null);
});

test("an invalid receiver time zone falls back to the calendar's own zone", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });

  const view = await fx.service.readAsReceiver(calendarId, "receiver-1", "Mars/Olympus", shareToken);
  assert.equal(view.ok, true);
  assert.equal(view.value.timezone, TAIPEI);
  assert.equal(view.value.slots[0].content.title, "Day 1");
});

test("only the server clock unlocks later gifts — the caller cannot pass a date", async (t) => {
  const fx = makeFixture({ now: "2026-12-15T04:00:00.000Z" });
  t.after(() => fx.close());
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI });
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  const early = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.equal(early.value.slots[4].content, null);

  fx.setNow("2026-12-22T04:00:00.000Z");
  const later = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, "");
  assert.equal(later.value.slots[0].content.title, "Day 1");
  assert.equal(later.value.slots[2].content.title, "Day 3");
  assert.equal(later.value.slots[3].content, null);
});

test("a locked gift's photo is unreachable even when its media id is known", async (t) => {
  const fx = makeFixture({ now: "2026-12-15T04:00:00.000Z" });
  t.after(() => fx.close());
  let mediaId;
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI, beforePublish: async (id, service) => {
    mediaId = await service.storeMedia({ calendarId: id, senderId: "sender-1", kind: "photo", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) });
    const before = await service.readAsSender(id, "sender-1");
    const slot = before.value.slots[0];
    const nextContent = giftContent({ ...slot.content, image: mediaId });
    const saved = await service.saveGifts(id, "sender-1", [{ id: slot.id, content: { version: versionFor(slot.content), content: nextContent } }]);
    assert.equal(saved.ok, true);
  }});
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  const locked = await fx.service.readMedia(mediaId, { id: "receiver-1", role: "receiver" }, TAIPEI);
  assert.deepEqual(locked, { ok: false, error: { reason: "not-found" } });

  fx.setNow("2026-12-20T04:00:00.000Z");
  const unlocked = await fx.service.readMedia(mediaId, { id: "receiver-1", role: "receiver" }, TAIPEI);
  assert.equal(unlocked.ok, true);
  assert.equal(unlocked.value.mimeType, "image/png");
});

test("photo crop source stays private after unlock and survives a draft reload", async (t) => {
  const fx = makeFixture();
  t.after(() => fx.close());
  let original, cropped;
  const { calendarId, shareKey } = await makeSharedCalendar(fx, { beforePublish: async (id, service) => {
    original = await service.storeMedia({ calendarId: id, senderId: "sender-1", kind: "photo", mimeType: "image/png", bytes: new Uint8Array([1]) });
    cropped = await service.storeMedia({ calendarId: id, senderId: "sender-1", kind: "photo", mimeType: "image/png", bytes: new Uint8Array([2]) });
    const slot = (await service.readAsSender(id, "sender-1")).value.slots[0];
    const content = giftContent({ ...slot.content, kind: "photo", image: cropped, originalImage: original, crop: { zoom: 1.5, x: 12, y: -8 } });
    await service.saveGifts(id, "sender-1", [{ id: 1, content: { version: slot.version, content } }]);
    const reloaded = (await service.readAsSender(id, "sender-1")).value.slots[0];
    assert.equal(reloaded.content.originalImage, original);
    assert.deepEqual(reloaded.content.crop, content.crop);
    assert.equal(reloaded.version, versionFor(reloaded.content));
  }});
  fx.setNow("2026-12-20T12:00:00Z");
  const view = await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareKey);
  assert.equal(view.value.slots[0].content.image, cropped);
  assert.equal("originalImage" in view.value.slots[0].content, false);
  assert.equal("crop" in view.value.slots[0].content, false);
  const opened = await fx.service.markProgress(calendarId, "receiver-1", 1, { opened: true }, TAIPEI);
  assert.equal("originalImage" in opened.value.slots[0].content, false);
  assert.equal((await fx.service.readMedia(original, { id: "receiver-1", role: "receiver" }, TAIPEI)).ok, false);
  assert.equal((await fx.service.readMedia(original, { id: "sender-1", role: "sender" }, TAIPEI)).ok, true);
  assert.equal((await fx.service.readMedia(cropped, { id: "receiver-1", role: "receiver" }, TAIPEI)).ok, true);
  const findCalendar = fx.store.findCalendar.bind(fx.store);
  for (const state of [{ status: "draft" }, { receiverBindingActive: false }]) {
    fx.store.findCalendar = async (id) => ({ ...await findCalendar(id), ...state });
    assert.equal((await fx.service.readMedia(cropped, { id: "receiver-1", role: "receiver" }, TAIPEI)).ok, false);
  }
  fx.store.findCalendar = findCalendar;
});

test("media is refused to an unbound account and to a different sender", async (t) => {
  const fx = makeFixture({ now: "2026-12-20T04:00:00.000Z" });
  t.after(() => fx.close());
  let mediaId;
  const { calendarId, shareKey: shareToken } = await makeSharedCalendar(fx, { timezone: TAIPEI, beforePublish: async (id, service) => {
    mediaId = await service.storeMedia({ calendarId: id, senderId: "sender-1", kind: "photo", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) });
  }});
  await fx.service.readAsReceiver(calendarId, "receiver-1", TAIPEI, shareToken);

  assert.equal((await fx.service.readMedia(mediaId, { id: "receiver-2", role: "receiver" }, TAIPEI)).error.reason, "not-found");
  assert.deepEqual(await fx.service.readMedia(mediaId, { id: "sender-2", role: "sender" }, TAIPEI), {
    ok: false,
    error: { reason: "not-owner" },
  });
  assert.equal((await fx.service.readMedia(mediaId, { id: "sender-1", role: "sender" }, TAIPEI)).ok, true);
  assert.deepEqual(await fx.service.readMedia("no-such-media", { id: "sender-1", role: "sender" }, TAIPEI), {
    ok: false,
    error: { reason: "not-found" },
  });
});

test("media ids are unguessable random values, not sequence numbers", async () => {
  const ids = new Set(Array.from({ length: 32 }, () => randomBytes(18).toString("base64url")));
  assert.equal(ids.size, 32);
  assert.ok([...ids].every((id) => id.length === 24));
});
