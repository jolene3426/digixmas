import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {MEDIA_RETENTION_END,mediaRetained,mediaTokenExpiry,retireManagedMedia} from '../src/lib/media-retention.ts';
import {registerSubmission} from '../src/lib/submission-store.ts';
import {registerMedia,readMedia,markMediaReady,mediaPath} from '../src/lib/submission-media.ts';

test('Taiwan midnight gates access and deletes managed committed media without deleting text', async t => {
  const db=new PGlite();t.after(()=>db.close());
  for(const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','012_media_retention.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`,import.meta.url),'utf8'));
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  const code='abcdefghijk2', id='abcdefghijklmnop';
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,'sender@example.test','succeeded')",[code]);
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,'sender@example.test','recipient@example.test',now())",[code]);
  await db.query("INSERT INTO digixmas.gift_content (gift_code,day,text,media_url) VALUES ($1,1,'keep this',$2)",[code,`media:${id}`]);
  await db.query("INSERT INTO digixmas.submission_media (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,'sender@example.test','photo','image/png','ready',$3)",[code,id,'a'.repeat(64)]);
  const stagedCode='abcdefghijk3', stagedId='staged_audio_12345';
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,'sender@example.test','preparing')",[stagedCode]);
  await db.query("INSERT INTO digixmas.submission_media (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,'sender@example.test','audio','audio/webm','pending',$3)",[stagedCode,stagedId,'b'.repeat(64)]);
  const before=new Date(MEDIA_RETENTION_END-1), at=new Date(MEDIA_RETENTION_END), removed=[];
  assert.equal(mediaRetained(before),true);assert.equal(mediaRetained(at),false);
  assert.equal(mediaTokenExpiry(MEDIA_RETENTION_END-60_000,300_000),MEDIA_RETENTION_END);
  assert.equal(mediaTokenExpiry(MEDIA_RETENTION_END,300_000),null);
  assert.deepEqual(await retireManagedMedia(client,async path=>removed.push(path),before),{checked:0,removed:0,errors:0});
  assert.deepEqual(await retireManagedMedia(client,async()=>{throw new Error('offline')},at),{checked:2,removed:0,errors:2});
  assert.equal((await db.query('SELECT retired_at FROM digixmas.submission_media WHERE media_id=$1',[id])).rows[0].retired_at,null);
  assert.deepEqual(await retireManagedMedia(client,async path=>removed.push(path),at),{checked:2,removed:2,errors:0});
  assert.deepEqual(new Set(removed),new Set([`digixmas/${code}/${id}`,`digixmas/${stagedCode}/${stagedId}`]));
  assert.equal((await db.query('SELECT text FROM digixmas.gift_content WHERE gift_code=$1',[code])).rows[0].text,'keep this');
  assert.ok((await db.query('SELECT retired_at FROM digixmas.submission_media WHERE media_id=$1',[id])).rows[0].retired_at);
  assert.deepEqual(await retireManagedMedia(client,async()=>assert.fail('already retired'),at),{checked:0,removed:0,errors:0});
});

test('after Taiwan deadline staging cannot register, retrieve, or mark media ready', async t => {
  const db=new PGlite();t.after(()=>db.close());
  for(const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','012_media_retention.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`,import.meta.url),'utf8'));
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows,transaction:build=>{const requests=build({query:(text,values=[])=>({text,values})});return db.transaction(async tx=>{const out=[];for(const q of requests)out.push((await tx.query(q.text,q.values)).rows);return out;});}};
  const code='abcdefghijk2', owner='sender@example.test', id='abcdefghijklmnop', digest='a'.repeat(64);
  await registerSubmission(client,owner,code);
  await db.query("UPDATE digixmas.submissions SET expires_at='2028-01-01' WHERE gift_code=$1",[code]);
  await registerMedia(client,owner,code,id,'photo','image/png',digest);
  await db.exec("CREATE SCHEMA fake_clock; CREATE FUNCTION fake_clock.now() RETURNS timestamptz LANGUAGE SQL AS 'SELECT TIMESTAMPTZ ''2027-01-31 16:00:00+00'''; SET search_path TO fake_clock, pg_catalog;");
  assert.equal(await readMedia(client,owner,code,id),null);
  assert.equal(await markMediaReady(client,code,id,mediaPath(code,id),'image/png',100,digest),false);
  assert.equal(await registerMedia(client,owner,code,'abcdefghijklmnopq','photo','image/png',digest),null);
});
