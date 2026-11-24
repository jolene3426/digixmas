import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { cleanupAbandonedMedia } from '../src/lib/media-cleanup.ts';
import { mediaPath } from '../src/lib/submission-media.ts';

const migrations = ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql', '008_media_digest.sql', '009_reminder_outbox.sql', '010_sender_reminder_preference.sql', '011_sender_confirmation.sql', '012_media_retention.sql', '013_submission_failure_reason.sql'];

async function setup() {
  const db = new PGlite();
  for (const file of migrations) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  return { db, client: { query: async (text, values = []) => (await db.query(text, values)).rows } };
}

// Gift codes are 12 chars from the DB-safe alphabet.
function code(n) {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  return 'aaaaaaaaaa' + chars[Math.floor(n / chars.length) % chars.length] + chars[n % chars.length];
}

async function addMedia(db, { code: giftCode = 'abcdefghijk2', id = 'abcdefghijklmnop', status = 'failed', expiry = "now() - interval '1 hour'", created = 'now()' } = {}) {
  await db.query(`INSERT INTO digixmas.submissions (gift_code,sender_email,status,expires_at) VALUES ($1,'sender@example.test',$2,${expiry}) ON CONFLICT (gift_code) DO NOTHING`, [giftCode, status]);
  await db.query("INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status,created_at) VALUES ($1,$2,'sender@example.test','photo','image/png','ready',$3)", [id, giftCode, created]);
}

test('cleanup only sweeps closed expired submissions and revisits their paths', async t => {
  const { db, client } = await setup();
  t.after(() => db.close());
  const examples = [
    ['abcdefghijk2', 'abcdefghijklmnop', 'preparing', "now() - interval '11 minutes'"],
    ['abcdefghijk3', 'abcdefghijklmnopq', 'preparing', "now() + interval '1 hour'"],
    ['abcdefghijk4', 'abcdefghijklmnopr', 'succeeded', "now() - interval '1 day'"],
    ['abcdefghijk5', 'abcdefghijklmnops', 'failed', "now() - interval '2 minutes'"],
  ];
  for (const [giftCode, id, state, expiry] of examples) await addMedia(db, { code: giftCode, id, status: state, expiry });
  const removed = [];
  assert.deepEqual(await cleanupAbandonedMedia(client, async path => { removed.push(path); }), { checked: 1, removed: 1, errors: 0 });
  assert.deepEqual(removed, ['digixmas/abcdefghijk2/abcdefghijklmnop']);
  assert.equal((await db.query('SELECT status FROM digixmas.submissions WHERE gift_code=$1', ['abcdefghijk2'])).rows[0].status, 'failed');
  assert.equal((await db.query('SELECT status FROM digixmas.submissions WHERE gift_code=$1', ['abcdefghijk4'])).rows[0].status, 'succeeded');
  assert.deepEqual(await cleanupAbandonedMedia(client, async () => { throw new Error('offline'); }), { checked: 1, removed: 0, errors: 1 });
  assert.deepEqual(await cleanupAbandonedMedia(client, async path => { removed.push(path); }), { checked: 1, removed: 1, errors: 0 });
  assert.equal(removed.length, 2);
});

test('a persistent first failure no longer starves later eligible media', async t => {
  const { db, client } = await setup();
  t.after(() => db.close());
  await addMedia(db, { id: 'bad_media_123456789', created: "'2026-01-01'" });
  await addMedia(db, { code: 'abcdefghijk3', id: 'later_media_1234567', created: "'2026-01-02'" });
  const attempts = [];
  for (let n = 0; n < 3; n++) await cleanupAbandonedMedia(client, async path => {
    attempts.push(path);
    if (path.includes('bad_media')) throw new Error('persistent error');
  }, 1);
  assert.equal(attempts.length, 3);
  assert.deepEqual(attempts.map(p => p.includes('bad_media')), [true, false, true]);
  assert.ok(attempts.filter(p => !p.includes('bad_media')).every(p => p === mediaPath('abcdefghijk3', 'later_media_1234567')));
});

test('default batch of 50 persistent failures lets the 51st item through and keeps everyone retried', async t => {
  const { db, client } = await setup();
  t.after(() => db.close());
  const ids = [];
  for (let n = 0; n < 51; n++) {
    const id = (n === 50 ? 'good_' : 'bad__') + String(n).padStart(15, '0');
    ids.push(id);
    await addMedia(db, { code: code(n), id, created: `'${new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString()}'` });
  }
  const seen = [];
  const sweep = () => cleanupAbandonedMedia(client, async path => {
    seen.push(path);
    if (path.includes('/bad__')) throw new Error('persistent error');
  });
  assert.deepEqual(await sweep(), { checked: 50, removed: 0, errors: 50 });
  // The 50 stamped failures rotate to the back, so the 51st is reached next.
  assert.deepEqual(await sweep(), { checked: 50, removed: 1, errors: 49 });
  assert.ok(seen.slice(50).includes(mediaPath(code(50), ids[50])));
  // No item starves: the failing ones keep being retried, and every id is attempted.
  for (let n = 0; n < 2; n++) await sweep();
  assert.deepEqual(new Set(seen), new Set(ids.map((id, n) => mediaPath(code(n), id))));
  assert.equal((await db.query("SELECT count(*)::int n FROM digixmas.submission_media WHERE cleanup_checked_at IS NOT NULL")).rows[0].n, 51);
});

test('failed items are retried until storage recovers, then late objects are swept without losing records', async t => {
  const { db, client } = await setup();
  t.after(() => db.close());
  await addMedia(db, { id: 'flaky_media_1234567' });
  const path = mediaPath('abcdefghijk2', 'flaky_media_1234567');
  assert.deepEqual(await cleanupAbandonedMedia(client, async () => { throw new Error('offline'); }), { checked: 1, removed: 0, errors: 1 });
  assert.deepEqual(await cleanupAbandonedMedia(client, async () => { throw new Error('offline'); }), { checked: 1, removed: 0, errors: 1 });
  const objects = new Set([path]);
  assert.deepEqual(await cleanupAbandonedMedia(client, async p => { objects.delete(p); }), { checked: 1, removed: 1, errors: 0 });
  assert.equal(objects.size, 0);
  // A late upload reappears at the same path and is caught on the next sweep.
  objects.add(path);
  assert.deepEqual(await cleanupAbandonedMedia(client, async p => { objects.delete(p); }), { checked: 1, removed: 1, errors: 0 });
  assert.equal(objects.size, 0);
  assert.equal((await db.query('SELECT count(*)::int n FROM digixmas.submission_media WHERE media_id=$1', ['flaky_media_1234567'])).rows[0].n, 1);
});

test('media referenced by a committed gift is never cleaned', async t => {
  const { db, client } = await setup();
  t.after(() => db.close());
  await addMedia(db, { code: 'abcdefghijk2', id: 'kept_media_1234567' });
  await db.query("UPDATE digixmas.submissions SET status='failed' WHERE gift_code='abcdefghijk2'");
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_name,completed_at) VALUES ('abcdefghijk2','sender@example.test','R',now())");
  await db.query("INSERT INTO digixmas.gift_days (gift_code,day,type) VALUES ('abcdefghijk2',1,'photo')");
  await db.query("INSERT INTO digixmas.gift_content (gift_code,day,media_url) VALUES ('abcdefghijk2',1,$1)", ['media:kept_media_1234567']);
  const removed = [];
  assert.deepEqual(await cleanupAbandonedMedia(client, async p => { removed.push(p); }), { checked: 0, removed: 0, errors: 0 });
  assert.deepEqual(removed, []);
  // The status sweep also leaves a committed gift's submission alone.
  await db.query("UPDATE digixmas.submissions SET status='preparing' WHERE gift_code='abcdefghijk2'");
  await cleanupAbandonedMedia(client, async () => {});
  assert.equal((await db.query("SELECT status FROM digixmas.submissions WHERE gift_code='abcdefghijk2'")).rows[0].status, 'preparing');
});

test('successful submission clears unused uploads but preserves the attached object', async t => {
  const {db,client}=await setup();t.after(()=>db.close());
  const giftCode='abcdefghijk2';
  await addMedia(db,{code:giftCode,id:'attached_media_12345',status:'succeeded'});
  await addMedia(db,{code:giftCode,id:'unused_media_123456',status:'succeeded'});
  await db.query("UPDATE digixmas.submissions SET updated_at=now()-interval '11 minutes' WHERE gift_code=$1",[giftCode]);
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,completed_at) VALUES ($1,'sender@example.test',now())",[giftCode]);
  await db.query("INSERT INTO digixmas.gift_content (gift_code,day,media_url) VALUES ($1,1,'media:attached_media_12345')",[giftCode]);
  const removed=[];
  assert.deepEqual(await cleanupAbandonedMedia(client,async path=>removed.push(path)),{checked:1,removed:1,errors:0});
  assert.deepEqual(removed,[mediaPath(giftCode,'unused_media_123456')]);
});

test('explicitly closed submission can clean unused media before its original expiry', async t => {
  const {db,client}=await setup();t.after(()=>db.close());
  const code='abcdefghijk2', id='closed_media_123456';
  await addMedia(db,{code,id,status:'failed',expiry:"now() + interval '1 hour'"});
  await db.query("UPDATE digixmas.submissions SET failure_reason='submission-closed',updated_at=now()-interval '11 minutes' WHERE gift_code=$1",[code]);
  const removed=[];
  assert.deepEqual(await cleanupAbandonedMedia(client,async path=>removed.push(path)),{checked:1,removed:1,errors:0});
  assert.deepEqual(removed,[mediaPath(code,id)]);
});
