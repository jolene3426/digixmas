import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { registerSubmission } from '../src/lib/submission-store.ts';
import { registerMedia, readMedia, markMediaReady, mediaPath, MAX_MEDIA_BYTES } from '../src/lib/submission-media.ts';

test('media registration and verified completion enforce owner, identity, type and size', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => {
      const requests = build({ query: (text, values = []) => ({ text, values }) });
      return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
    },
  };
  const code = 'abcdefghijk2', id = 'abcdefghijklmnop', owner = 'alice@example.test';
  await registerSubmission(client, owner, code);
  assert.equal(await registerMedia(client, 'bob@example.test', code, id, 'photo', 'image/png'), null);
  assert.equal(await registerMedia(client, owner, code, id, 'toString', 'image/png'), null);
  const pending = await registerMedia(client, owner, code, id, 'photo', 'image/png');
  assert.equal(pending.status, 'pending');
  assert.equal(await readMedia(client, 'bob@example.test', code, id), null);
  assert.equal((await readMedia(client, owner, code, id)).status, 'pending');
  assert.equal((await registerMedia(client, owner, code, id, 'photo', 'image/png')).status, 'pending');
  assert.equal(await registerMedia(client, owner, code, id, 'photo', 'image/jpeg'), null);
  assert.equal(await markMediaReady(client, code, id, 'wrong-path', 'image/png', 1), false);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES + 1), false);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES), true);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES), true);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', 2), false);
  assert.equal((await registerMedia(client, owner, code, id, 'photo', 'image/png')).status, 'ready');
  assert.equal((await readMedia(client, owner, code, id)).size, MAX_MEDIA_BYTES);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.submission_media')).rows[0].n, 1);
  const lateId = 'abcdefghijklmnopq';
  assert.equal((await registerMedia(client, owner, code, lateId, 'photo', 'image/png')).status, 'pending');
  await db.query("UPDATE digixmas.submissions SET status='failed',expires_at=now()-interval '1 second' WHERE gift_code=$1", [code]);
  assert.equal(await markMediaReady(client, code, lateId, mediaPath(code, lateId), 'image/png', 10), false);
  assert.equal(await readMedia(client, owner, code, lateId), null);
  assert.equal(await readMedia(client, owner, code, id), null);
  assert.equal((await db.query('SELECT status FROM digixmas.submission_media WHERE media_id=$1', [lateId])).rows[0].status, 'pending');
});
