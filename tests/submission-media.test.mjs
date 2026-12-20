import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { finalizeSubmission, registerSubmission } from '../src/lib/submission-store.ts';
import { registerMedia, readMedia, markMediaReady, mediaPath, MAX_AUDIO_BYTES, MAX_MEDIA_BYTES } from '../src/lib/submission-media.ts';
import { authorizedMediaPath, authorizedMediaPaths } from '../src/lib/media-access.ts';

test('media registration and verified completion enforce owner, identity, type and size', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql', '008_media_digest.sql', '009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','012_media_retention.sql','013_submission_failure_reason.sql','014_account_profiles.sql','025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => {
      const requests = build({ query: (text, values = []) => ({ text, values }) });
      return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
    },
  };
  const code = 'abcdefghijk2', id = 'abcdefghijklmnop', owner = 'alice@example.test', digest = 'a'.repeat(64);
  await registerSubmission(client, owner, code);
  assert.equal(await registerMedia(client, 'bob@example.test', code, id, 'photo', 'image/png', digest), null);
  assert.equal(await registerMedia(client, owner, code, id, 'toString', 'image/png', digest), null);
  const pending = await registerMedia(client, owner, code, id, 'photo', 'image/png', digest);
  assert.equal(pending.status, 'pending');
  assert.equal(await readMedia(client, 'bob@example.test', code, id), null);
  assert.equal((await readMedia(client, owner, code, id)).status, 'pending');
  assert.equal((await registerMedia(client, owner, code, id, 'photo', 'image/png', digest)).status, 'pending');
  assert.equal(await registerMedia(client, owner, code, id, 'photo', 'image/jpeg', digest), null);
  assert.equal(await registerMedia(client, owner, code, id, 'photo', 'image/png', 'b'.repeat(64)), null);
  assert.equal(await markMediaReady(client, code, id, 'wrong-path', 'image/png', 1, digest), false);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES + 1, digest), false);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES, digest), true);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', MAX_MEDIA_BYTES, digest), true);
  assert.equal(await markMediaReady(client, code, id, mediaPath(code, id), 'image/png', 2, digest), false);
  assert.equal((await registerMedia(client, owner, code, id, 'photo', 'image/png', digest)).status, 'ready');
  assert.equal((await readMedia(client, owner, code, id)).size, MAX_MEDIA_BYTES);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.submission_media')).rows[0].n, 1);
  const audioId = 'audio_test_12345678';
  await registerMedia(client, owner, code, audioId, 'audio', 'audio/webm', digest);
  assert.equal(await markMediaReady(client, code, audioId, mediaPath(code, audioId), 'audio/webm', MAX_AUDIO_BYTES + 1, digest), false);
  assert.equal(await markMediaReady(client, code, audioId, mediaPath(code, audioId), 'audio/webm', MAX_AUDIO_BYTES, digest), true);
  const lateId = 'abcdefghijklmnopq';
  assert.equal((await registerMedia(client, owner, code, lateId, 'photo', 'image/png', digest)).status, 'pending');
  await db.query("UPDATE digixmas.submissions SET status='failed',expires_at=now()-interval '1 second' WHERE gift_code=$1", [code]);
  assert.equal(await markMediaReady(client, code, lateId, mediaPath(code, lateId), 'image/png', 10, digest), false);
  assert.equal(await readMedia(client, owner, code, lateId), null);
  assert.equal(await readMedia(client, owner, code, id), null);
  assert.equal((await db.query('SELECT status FROM digixmas.submission_media WHERE media_id=$1', [lateId])).rows[0].status, 'pending');
});

test('finalize accepts only ready media owned by the same submission', async t => {
  // The authorization assertions below deliberately straddle the fixed Dec 19 release.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T04:00:00Z') });
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql', '008_media_digest.sql', '009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','012_media_retention.sql','013_submission_failure_reason.sql','014_account_profiles.sql','025_reminder_language.sql','026_flexible_countdown.sql','027_claim_based_countdown.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => {
      const requests = build({ query: (text, values = []) => ({ text, values }) });
      return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
    },
  };
  const code = 'abcdefghijk2', otherCode = 'abcdefghijk3', id = 'abcdefghijklmnop', owner = 'alice@example.test', digest = 'a'.repeat(64);
  await db.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Alice')", [owner]);
  await registerSubmission(client, owner, code);
  await registerSubmission(client, owner, otherCode);
  await registerMedia(client, owner, otherCode, id, 'photo', 'image/png', digest);
  await markMediaReady(client, otherCode, id, mediaPath(otherCode, id), 'image/png', 20, digest);
  const payload = { idempotencyKey: code, timezone: 'Asia/Taipei', recipientName: 'Friend', gifts: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, date: `2026-12-${19 + i}`, content: i === 0 ? { kind: 'photo', image: id } : { kind: 'snow' } })) };
  assert.equal((await finalizeSubmission(client, owner, payload, 'local-key')).error, 'media-not-ready');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n, 0);
  const ownId = 'abcdefghijklmnopq';
  payload.gifts[0].content.image = ownId;
  await registerMedia(client, owner, code, ownId, 'photo', 'image/png', digest);
  assert.equal((await finalizeSubmission(client, owner, payload, 'local-key')).error, 'media-not-ready');
  await markMediaReady(client, code, ownId, mediaPath(code, ownId), 'image/png', 20, digest);
  assert.equal((await finalizeSubmission(client, owner, payload, 'local-key')).status, 201);
  assert.equal((await finalizeSubmission(client, owner, payload, 'local-key')).status, 201);
  assert.equal((await db.query('SELECT media_url FROM digixmas.gift_content WHERE gift_code=$1 AND day=1', [code])).rows[0].media_url, `media:${ownId}`);
  await db.query('UPDATE digixmas.gifts SET recipient_email=$1 WHERE gift_code=$2', ['bob@example.test', code]);
  await db.query('INSERT INTO digixmas.recipient_settings (gift_code, timezone) VALUES ($1,$2)', [code, 'Asia/Taipei']);
  const before = new Date('2026-12-18T15:59:59Z');
  const unlocked = new Date('2026-12-18T16:00:00Z');
  assert.equal(await authorizedMediaPath(client, code, 1, 'bob@example.test', before), null);
  assert.equal(await authorizedMediaPath(client, code, 1, 'mallory@example.test', unlocked), null);
  assert.equal(await authorizedMediaPath(client, code, 1, owner, unlocked), null);
  assert.equal(await authorizedMediaPath(client, code, 1, 'bob@example.test', unlocked), mediaPath(code, ownId));
  assert.equal((await authorizedMediaPaths(client, code, [1,2], 'bob@example.test', unlocked)).get(1), mediaPath(code, ownId));
  assert.equal((await authorizedMediaPaths(client, code, [1,2], 'mallory@example.test', unlocked)).size, 0);
  assert.equal((await authorizedMediaPaths(client, code, [1,2], owner, unlocked)).size, 0);
  await db.query('UPDATE digixmas.opens SET opened_date=$1 WHERE gift_code=$2 AND day=1', ['2026-12-19',code]);
  assert.equal(await authorizedMediaPath(client, code, 1, owner, unlocked), null);
  assert.equal(await authorizedMediaPath(client, code, 1, 'bob@example.test', unlocked), mediaPath(code, ownId));
  assert.equal(await authorizedMediaPath(client, code, 1, owner, before), null);
  assert.equal(await authorizedMediaPath(client, code, 1, 'bob@example.test', new Date('2027-01-31T15:59:59Z')), mediaPath(code, ownId));
  assert.equal(await authorizedMediaPath(client, code, 1, 'bob@example.test', new Date('2027-01-31T16:00:00Z')), null);
  assert.equal(await authorizedMediaPath(client, code, 2, 'bob@example.test', unlocked), null);
});
