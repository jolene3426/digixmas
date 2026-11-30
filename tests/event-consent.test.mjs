import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { getEventConsent, setEventConsent } from '../src/lib/event-consent.ts';

test('event consent defaults off, belongs to one account, and can be revoked', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/003_fix_gift_code_check.sql', import.meta.url), 'utf8'));
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email) VALUES ('abcdefghijk2','existing@example.test')");
  await db.exec(readFileSync(new URL('../db/migrations/017_event_consents.sql', import.meta.url), 'utf8'));
  assert.equal((await db.query("SELECT sender_email FROM digixmas.gifts WHERE gift_code='abcdefghijk2'")).rows[0].sender_email, 'existing@example.test');
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows };
  const alice = 'alice@example.test', bob = 'bob@example.test';
  assert.equal(await getEventConsent(client, alice), false);
  assert.equal(await setEventConsent(client, alice, true), true);
  assert.equal(await getEventConsent(client, bob), false);
  const first = (await db.query('SELECT consented_at FROM digixmas.event_consents WHERE email=$1', [alice])).rows[0].consented_at;
  assert.equal(await setEventConsent(client, alice, true), true);
  assert.deepEqual((await db.query('SELECT consented_at FROM digixmas.event_consents WHERE email=$1', [alice])).rows[0].consented_at, first);
  assert.equal(await setEventConsent(client, alice, false), false);
  assert.equal(await getEventConsent(client, alice), false);
  assert.equal(await getEventConsent(client, bob), false);
  assert.equal(await setEventConsent(client, alice, true), true);
  assert.equal(await getEventConsent(client, alice), true);
});
