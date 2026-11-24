import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createBindingStore, resolveLoginWithStore } from '../src/lib/access.ts';

test('sender preview never binds and first recipient remains bound', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const code = 'abcdefghijk2', sender = 'sender@example.test';
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email) VALUES ($1,$2)', [code, sender]);
  const store = createBindingStore(async (text, values = []) => (await db.query(text, values)).rows);
  assert.equal((await resolveLoginWithStore(code, 'alice@example.test', null, store)).action, 'missing');
  await db.query('UPDATE digixmas.gifts SET completed_at=now() WHERE gift_code=$1', [code]);
  assert.equal((await resolveLoginWithStore(code, sender, null, store)).action, 'preview');
  assert.equal((await store.get(code)).recipient_email, null);
  const results = await Promise.all(['alice@example.test', 'bob@example.test'].map(email => resolveLoginWithStore(code, email, null, store)));
  assert.deepEqual(results.map(result => result.action).sort(), ['blocked', 'bound']);
  const winner = (await store.get(code)).recipient_email;
  const other = winner === 'alice@example.test' ? 'bob@example.test' : 'alice@example.test';
  assert.equal((await resolveLoginWithStore(code, winner, null, store)).action, 'enter');
  assert.equal((await resolveLoginWithStore(code, other, null, store)).action, 'blocked');
  assert.equal((await store.get(code)).recipient_email, winner);
});
