import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {authorizedMediaPath} from '../src/lib/media-access.ts';
import {GET} from '../src/app/api/gift/sent/route.ts';

test('sender activity endpoint is retired regardless of identity', async () => {
  const response = await GET();
  assert.equal(response.status, 410);
  assert.deepEqual(await response.json(), {error: 'endpoint-retired'});
});

test('only bound recipient can read unlocked media after opening', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','005_submission_state.sql','006_private_media.sql','008_media_digest.sql','012_media_retention.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const code='abcdefghijk2', id='abcdefghijklmnop';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,'sender@example.test','recipient@example.test',now())",[code]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone) VALUES ($1,'Asia/Taipei')",[code]);
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,'sender@example.test','succeeded')",[code]);
  await db.query("INSERT INTO digixmas.gift_content (gift_code,day,media_url) VALUES ($1,1,$2)",[code,`media:${id}`]);
  await db.query("INSERT INTO digixmas.submission_media (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,'sender@example.test','photo','image/png','ready',$3)",[code,id,'a'.repeat(64)]);
  await db.query("INSERT INTO digixmas.opens (gift_code,day,opened_date) VALUES ($1,1,'2026-12-19')",[code]);
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  const now=new Date('2026-12-19T12:00:00Z');
  assert.equal(await authorizedMediaPath(client,code,1,'sender@example.test',now),null);
  assert.equal(await authorizedMediaPath(client,code,1,'other@example.test',now),null);
  assert.equal(await authorizedMediaPath(client,code,1,'recipient@example.test',now),`digixmas/${code}/${id}`);
  assert.equal(await authorizedMediaPath(client,code,1,'recipient@example.test',new Date('2026-12-18T12:00:00Z')),null);
});
