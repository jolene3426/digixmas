import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { loadRoute, post, stubServer } from './fixtures/route-stubs.mjs';

test('batch signs only the bound recipient’s unlocked, retained private media', async t => {
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-20T12:00:00Z')});
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','008_media_digest.sql','012_media_retention.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url),'utf8'));
  const code='abcdefghijk2', client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,'sender@example.test','recipient@example.test',now())",[code]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone) VALUES ($1,'Asia/Taipei')",[code]);
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,'sender@example.test','succeeded')",[code]);
  for (const day of [1,2]) {
    const id=`testmedia_${String(day).padStart(8,'0')}`;
    await db.query('INSERT INTO digixmas.gift_content (gift_code,day,media_url) VALUES ($1,$2,$3)',[code,day,`media:${id}`]);
    await db.query("INSERT INTO digixmas.submission_media (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,'sender@example.test','photo','image/png','ready',$3)",[code,id,'a'.repeat(64)]);
  }
  let heads=0, signed=0;
  mock.module('@vercel/blob',{namedExports:{
    head:async () => {heads++; return {pathname:'digixmas-private-store-check',url:'https://batchtest.private.blob.vercel-storage.com/digixmas-private-store-check'};},
    issueSignedToken:async ({pathname}) => pathname,
    presignUrl:async (pathname) => {signed++; return {presignedUrl:`https://batchtest.private.blob.vercel-storage.com/${pathname}?fake=1`};},
  }});
  const env={VERCEL_ENV:'preview',DIGIXMAS_PREVIEW_CLOCK_GIFT:code,DIGIXMAS_PREVIEW_CLOCK_TIME:'2026-12-20T12:00:00Z',DIGIXMAS_PRIVATE_BLOB_STORE_ID:'batchtest',DIGIXMAS_PRIVATE_BLOB_TOKEN:'fake-only'};
  stubServer(t,{email:'recipient@example.test',client,env});
  const route=await loadRoute('gift/media/access/batch');
  const response=await route.POST(post({code,days:[1,2]}));
  assert.equal(response.status,200);
  const result=await response.json();
  assert.deepEqual(result.items.map(item=>item.day),[1,2]);
  assert.equal(signed,2); assert.equal(heads,1);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal((await route.POST(post({code,days:[1,1]}))).status,400);
  stubServer(t,{email:'sender@example.test',client});
  const unauthorized=await route.POST(post({code,days:[1]}));
  assert.equal(unauthorized.status,404);
  assert.deepEqual((await unauthorized.json()).failures,[{day:1,error:'not-found'}]);
  stubServer(t,{email:'recipient@example.test',client});
  const partial=await route.POST(post({code,days:[1,3]}));
  assert.equal(partial.status,200, 'one missing photo must not fail the whole batch');
  const partialResult=await partial.json();
  assert.deepEqual(partialResult.items.map(item=>item.day),[1]);
  assert.deepEqual(partialResult.failures,[{day:3,error:'not-found'}]);
  assert.equal(signed,3, 'only the authorized photo is signed again');
});
