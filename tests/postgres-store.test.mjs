import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgresCalendarStore } from '../src/storage/postgres-store.ts';

class FakeSql {
  calls = [];
  bound = false;
  gifts = [{ gift_id: 2, label: '第二份', gift_date: null, status: 'draft', title: '信', note: '內容', image: '', audio: '', theme: '', details: JSON.stringify({ kind: 'letter', signature: 'J', caption: '', frame: 0, dough: '原味' }), version: 'v1' }];
  async query(text, values = []) {
    this.calls.push({ text, values });
    if (text.includes('SELECT name FROM profiles')) return [{ name: 'Jolene' }];
    if (text.includes('UPDATE calendars SET receiver_id')) {
      if (this.bound) return [];
      this.bound = true;
      return [{ id: values[2] }];
    }
    if (text.includes('SELECT * FROM gifts')) return this.gifts;
    if (text.includes('SELECT gift_id, opened_at')) return [{ gift_id: 2, opened_at: '2026-12-20T10:00:00Z', hanging_at: null }];
    if (text.includes('SELECT consent')) return [{ consent: true }];
    if (text.includes('INSERT INTO progress')) return text.includes('WHERE EXISTS') ? [{ gift_id: values[1] }] : [];
    if (text.includes('encode(bytes, \'base64\')')) return [{ calendar_id: 'c1', kind: 'photo', mime_type: 'image/png', bytes_base64: 'AQID' }];
    return [];
  }
  async transaction(statements) {
    this.calls.push({ transaction: statements });
    return statements.map(() => []);
  }
}

test('adapter maps profile, consent, gifts, progress and media with parameterized queries', async () => {
  const db = new FakeSql();
  const store = new PostgresCalendarStore('', 'test-key', db);
  assert.equal(await store.createProfile('u1', 'Jolene'), 'Jolene');
  await store.setReminderConsent('c1', 'u1', true);
  assert.equal(await store.getReminderConsent('c1', 'u1'), true);
  assert.deepEqual(await store.getGifts('c1'), [{ id: 2, label: '第二份', date: null, status: 'draft', content: { kind: 'letter', signature: 'J', caption: '', frame: 0, dough: '原味', title: '信', note: '內容', image: '', audio: '', theme: '' }, version: 'v1' }]);
  assert.deepEqual(await store.getProgress('c1'), { '2': { openedAt: '2026-12-20T10:00:00Z', hangingAt: null } });
  await store.setProgress('c1', 2, { hangingAt: '2026-12-20T10:05:00Z' });
  const media = await store.getMedia('m1');
  assert.deepEqual([...media.bytes], [1, 2, 3]);
  await store.putMedia({ id: 'm2', calendarId: 'c1', kind: 'photo', mimeType: 'image/png', bytes: new Uint8Array([1, 2, 3]), createdAt: '2026-12-19T00:00:00Z' });
  const upload = db.calls.find(call => call.text?.includes('INSERT INTO media'));
  assert.equal(upload.values[4], 'AQID');
  assert.match(upload.text, /decode\(\$5, 'base64'\)/);
  assert.ok(db.calls.every(call => call.transaction || !/\b(?:u1|c1|Jolene)\b/.test(call.text)));
  assert.match(db.calls.find(call => call.text?.includes('INSERT INTO progress')).text, /WHERE EXISTS/);
});

test('receiver binding is an atomic compare-and-set and rejects the next claimant', async () => {
  const db = new FakeSql();
  const store = new PostgresCalendarStore('', 'test-key', db);
  await store.bindReceiver('c1', 'first', '2026-12-19T10:00:00Z');
  await assert.rejects(store.bindReceiver('c1', 'second', '2026-12-19T10:01:00Z'), /receiver already bound/);
  const bind = db.calls[0];
  assert.match(bind.text, /receiver_id IS NULL RETURNING id/);
  assert.deepEqual(bind.values, ['first', '2026-12-19T10:00:00Z', 'c1']);
});

test('gift replacement is submitted as one transaction and preserves details/version', async () => {
  const db = new FakeSql();
  const store = new PostgresCalendarStore('', 'test-key', db);
  const content = { kind: 'letter', title: 'Hello', note: 'note', signature: 'J', caption: '', frame: 1, dough: '原味', image: '', audio: '', theme: '' };
  await store.putGifts('c1', [{ id: 1, label: '第一份', date: '2026-12-19', status: 'scheduled', content, version: 'digest', expected: null }]);
  const tx = db.calls[0].transaction;
  assert.equal(tx.length, 4);
  assert.match(tx[0].text, /FOR UPDATE/);
  assert.match(tx[1].text, /jsonb_to_recordset/);
  assert.match(tx[2].text, /ON CONFLICT \(calendar_id, gift_id\) DO UPDATE/);
  assert.equal(tx[2].values[10], JSON.stringify({ kind: 'letter', signature: 'J', caption: '', frame: 1, dough: '原味', originalImage: undefined, crop: undefined }));
  assert.equal(tx[2].values[11], 'digest');
});

test('crop metadata round trips in details without changing legacy content', async () => {
  const db = new FakeSql();
  const store = new PostgresCalendarStore('', 'test-key', db);
  const legacy = (await store.getGifts('c1'))[0].content;
  assert.equal('originalImage' in legacy, false);
  assert.equal('crop' in legacy, false);
  const content = { ...legacy, originalImage: 'private-original', crop: { zoom: 2, x: 3, y: -4 } };
  await store.putGifts('c1', [{ id: 2, label: '第二份', date: null, status: 'draft', content, version: 'v2', expected: null }]);
  const details = db.calls.find(call => call.transaction).transaction[2].values[10];
  db.gifts[0].details = details;
  assert.deepEqual((await store.getGifts('c1'))[0].content, content);
});
