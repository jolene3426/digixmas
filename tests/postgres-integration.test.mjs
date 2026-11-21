import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { CalendarService } from '../src/storage/calendar-service.ts';
import { PostgresCalendarStore } from '../src/storage/postgres-store.ts';

function setup(db) {
  const client = {
    query: async (sql, args = []) => (await db.query(sql, args)).rows,
    transaction: async statements => db.transaction(async tx => {
      const results = [];
      for (const statement of statements) results.push((await tx.query(statement.text, statement.values)).rows);
      return results;
    }),
  };
  const store = new PostgresCalendarStore('', 'isolated-test-key', client);
  return { store, service: new CalendarService({ store, key: 'isolated-test-key', clock: () => new Date('2026-12-20T04:00:00Z') }) };
}

test('Postgres schema preserves names, gifts, private media, binding, consent and progress across restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'digixmas-pg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let db = new PGlite(join(dir, 'data'));
  await db.exec(readFileSync(new URL('../src/storage/postgres-schema.sql', import.meta.url), 'utf8'));
  let { store, service } = setup(db);
  assert.equal(await store.createProfile('receiver', '測試收件人'), '測試收件人');
  const created = await service.createCalendar({ senderId: 'sender', timezone: 'Asia/Taipei' });
  const bytes = Uint8Array.from([0, 1, 128, 255]);
  const media = await service.storeMedia({ calendarId: created.id, senderId: 'sender', kind: 'photo', mimeType: 'image/png', bytes });
  const original = await service.storeMedia({ calendarId: created.id, senderId: 'sender', kind: 'photo', mimeType: 'image/png', bytes });
  const updates = created.slots.map((slot, index) => ({
    id: slot.id, date: `2026-12-${19 + index}`, ifVersion: slot.version,
    content: { version: slot.version, content: { kind: index === 2 ? 'photo' : 'snow', title: '', note: index === 2 ? 'future secret' : '', signature: '', caption: '', frame: 0, dough: '原味', image: index === 2 ? media : '', audio: '', theme: '', ...(index === 2 ? { originalImage: original, crop: { zoom: 2, x: 4, y: -3 } } : {}) } },
  }));
  assert.equal((await service.saveGifts(created.id, 'sender', updates)).ok, true);
  const published = await service.publish(created.id, 'sender', '測試收件人');
  assert.equal(published.ok, true);
  const key = published.value.shareKey;
  const claim = await Promise.allSettled([
    store.bindReceiver(created.id, 'receiver', '2026-12-20T04:00:00Z'),
    store.bindReceiver(created.id, 'other', '2026-12-20T04:00:00Z'),
  ]);
  assert.equal(claim.filter(result => result.status === 'fulfilled').length, 1);
  const winner = (await store.findCalendar(created.id)).receiverId;
  assert.ok(winner === 'receiver' || winner === 'other');
  // Continue with the account that actually won the claim.
  const loser = winner === 'receiver' ? 'other' : 'receiver';
  const bound = await service.readAsReceiver(created.id, winner, 'Asia/Taipei', key);
  assert.equal(bound.ok, true);
  assert.equal(bound.value.slots[2].content, null);
  assert.equal((await service.readMedia(media, { id: winner, role: 'receiver' }, 'Asia/Taipei')).ok, false);
  assert.equal((await service.readAsReceiver(created.id, loser, 'Asia/Taipei', key)).ok, false);
  assert.equal((await service.reminderConsent(created.id, winner, 'Asia/Taipei', true)).value, true);
  assert.equal((await service.markProgress(created.id, winner, 1, { opened: true }, 'Asia/Taipei')).ok, true);
  await db.close();
  db = new PGlite(join(dir, 'data'));
  ({ store, service } = setup(db));
  assert.equal(await store.getProfile('receiver'), '測試收件人');
  assert.equal((await service.reminderConsent(created.id, winner, 'Asia/Taipei')).value, true);
  assert.ok((await service.readAsReceiver(created.id, winner, 'Asia/Taipei', '')).value.slots[0].progress.openedAt);
  assert.equal((await service.readAsSender(created.id, 'sender')).value.shareKey, key);
  const restored = (await service.readAsSender(created.id, 'sender')).value.slots[2].content;
  assert.equal(restored.originalImage, original);
  assert.deepEqual(restored.crop, { zoom: 2, x: 4, y: -3 });
  assert.deepEqual([...(await service.readMedia(media, { id: 'sender', role: 'sender' }, 'Asia/Taipei')).value.bytes], [...bytes]);
  await db.close();
});

test('Postgres transactions reject an edit that races with publish validation', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'digixmas-pg-race-'));
  const db = new PGlite(join(dir, 'data'));
  t.after(async () => { await db.close(); rmSync(dir, { recursive: true, force: true }); });
  await db.exec(readFileSync(new URL('../src/storage/postgres-schema.sql', import.meta.url), 'utf8'));
  const { store, service } = setup(db);
  const created = await service.createCalendar({ senderId: 'sender', timezone: 'Asia/Taipei' });
  await service.saveGifts(created.id, 'sender', created.slots.map((slot, index) => ({
    id: slot.id,
    date: `2026-12-${19 + index}`,
    content: { version: slot.version, content: { kind: 'snow', title: `gift ${slot.id}`, note: '', signature: '', caption: '', frame: 0, dough: '原味', image: '', audio: '', theme: '' } },
  })));

  let resume;
  let reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { resume = resolve; });
  const publish = store.publishCalendar.bind(store);
  store.publishCalendar = async (...args) => { reached(); await blocked; return publish(...args); };
  const publishing = service.publish(created.id, 'sender', '測試收件人');
  await waiting;
  const current = await service.readAsSender(created.id, 'sender');
  await service.saveGifts(created.id, 'sender', [{
    id: 1,
    content: { version: current.value.slots[0].version, content: { ...current.value.slots[0].content, title: 'changed after validation' } },
  }]);
  resume();
  await assert.rejects(publishing, /version-mismatch/);
  assert.equal((await service.readAsSender(created.id, 'sender')).value.status, 'draft');
});
