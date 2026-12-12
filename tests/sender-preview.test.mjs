import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { loadRoute, stubServer } from './fixtures/route-stubs.mjs';

test('sent calendar preview is sender-only, read-only and signs only linked retained media', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-12T00:00:00Z') });
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init','003_fix_gift_code_check','004_allow_multiple_received_calendars',
    '005_submission_state','006_private_media','008_media_digest','012_media_retention']) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}.sql`, import.meta.url), 'utf8'));
  }
  const code = 'abcdefghijk2', owner = 'sender@example.test';
  await db.query(`INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_name,recipient_email,completed_at)
    VALUES ($1,$2,'Mia','recipient@example.test',now())`, [code, owner]);
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,$2,'succeeded')", [code, owner]);
  for (const [i, type] of ['letter','photo','bear','ginger','snow','letter','photo'].entries()) {
    const day = i + 1, id = 'preview_media_000' + day;
    await db.query('INSERT INTO digixmas.gift_days (gift_code,day,type) VALUES ($1,$2,$3)', [code,day,type]);
    const media = type === 'photo' || type === 'bear';
    await db.query(`INSERT INTO digixmas.gift_content (gift_code,day,text,media_url,details)
      VALUES ($1,$2,'hello',$3,'{"signature":"J","frame":1}')`, [code,day,media ? 'media:' + id : null]);
    if (media) await db.query(`INSERT INTO digixmas.submission_media
      (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,$3,$4,$5,'ready',$6)`,
      [code,id,owner,type === 'bear' ? 'audio' : 'photo',type === 'bear' ? 'audio/webm' : 'image/png','a'.repeat(64)]);
  }
  await db.exec("UPDATE digixmas.submission_media SET retired_at=now() WHERE media_id='preview_media_0007'");
  const signed = [];
  mock.module('@vercel/blob', { namedExports: {
    head: async pathname => ({ pathname, url: 'https://sent.private.blob.vercel-storage.com/' + pathname }),
    issueSignedToken: async ({ pathname, operations }) => { signed.push({ pathname, operations }); return pathname; },
    presignUrl: async pathname => ({ presignedUrl: 'https://sent.private.blob.vercel-storage.com/' + pathname }),
  } });
  const client = { query: async (sql, values) => {
    assert.match(sql, /^\s*SELECT/i);
    return (await db.query(sql, values)).rows;
  } };
  const login = email => stubServer(t, { email, client, env: {
    DIGIXMAS_PRIVATE_BLOB_STORE_ID: 'sent', DIGIXMAS_PRIVATE_BLOB_TOKEN: 'fake-only',
  } });
  login(null);
  const route = await loadRoute('gift/sender-preview');
  const get = (key = code) => route.GET(new Request('https://example.test/api/gift/sender-preview?code=' + key));
  for (const email of [null,'recipient@example.test','other@example.test']) {
    login(email);
    const denied = await get();
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: 'not-found' });
  }
  login(owner);
  assert.equal((await get('abcdefghijk3')).status, 404);
  assert.equal(signed.length, 0);
  const response = await get();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const data = await response.json();
  assert.equal(data.recipient, 'Mia');
  assert.equal(data.gifts.length, 7);
  assert.equal(data.gifts[0].signature, 'J');
  assert.equal(data.gifts[1].frame, 1);
  assert.match(data.gifts[1].photo, /preview_media_0002$/);
  assert.match(data.gifts[2].audio, /preview_media_0003$/);
  assert.equal(data.gifts[6].photo, undefined);
  assert.equal(signed.length, 2);
  assert.ok(signed.every(s => s.operations.join() === 'get'));
  t.mock.timers.setTime(Date.parse('2027-01-31T16:00:00Z'));
  const expired = await (await get()).json();
  assert.equal(expired.expired, true);
  assert.equal(expired.gifts[2].audio, undefined);
  assert.equal(signed.length, 2);
  await db.exec('CREATE TABLE digixmas.calendar_unlocks (gift_code text, enabled boolean)');
  await db.query('INSERT INTO digixmas.calendar_unlocks VALUES ($1,false)', [code]);
  assert.equal((await get()).status, 404);
});
