import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { cleanupAbandonedMedia } from '../src/lib/media-cleanup.ts';

test('cleanup only sweeps closed expired submissions and revisits their paths', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows };
  const examples = [
    ['abcdefghijk2', 'abcdefghijklmnop', 'preparing', "now() - interval '11 minutes'"],
    ['abcdefghijk3', 'abcdefghijklmnopq', 'preparing', "now() + interval '1 hour'"],
    ['abcdefghijk4', 'abcdefghijklmnopr', 'succeeded', "now() - interval '1 day'"],
    ['abcdefghijk5', 'abcdefghijklmnops', 'failed', "now() - interval '2 minutes'"],
  ];
  for (const [code, id, state, expiry] of examples) {
    await db.query(`INSERT INTO digixmas.submissions (gift_code,sender_email,status,expires_at) VALUES ($1,'sender@example.test',$2,${expiry})`, [code, state]);
    await db.query("INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status) VALUES ($1,$2,'sender@example.test','photo','image/png','ready')", [id, code]);
  }
  const removed = [];
  assert.deepEqual(await cleanupAbandonedMedia(client, async path => { removed.push(path); }), { checked: 1, removed: 1, errors: 0 });
  assert.deepEqual(removed, ['digixmas/abcdefghijk2/abcdefghijklmnop']);
  assert.equal((await db.query('SELECT status FROM digixmas.submissions WHERE gift_code=$1', ['abcdefghijk2'])).rows[0].status, 'failed');
  assert.equal((await db.query('SELECT status FROM digixmas.submissions WHERE gift_code=$1', ['abcdefghijk4'])).rows[0].status, 'succeeded');
  assert.deepEqual(await cleanupAbandonedMedia(client, async () => { throw new Error('offline'); }), { checked: 1, removed: 0, errors: 1 });
  assert.deepEqual(await cleanupAbandonedMedia(client, async path => { removed.push(path); }), { checked: 1, removed: 1, errors: 0 });
  assert.equal(removed.length, 2);
});
