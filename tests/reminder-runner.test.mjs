import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {runReminderBatch} from '../src/lib/reminder-runner.ts';

test('local reminder batch sends eligible once and never sends without consent', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`,import.meta.url),'utf8'));
  const client = {query:async(text,values=[]) => (await db.query(text,values)).rows, transaction:build=>{const requests=build({query:(text,values=[])=>({text,values})});return db.transaction(async tx=>{const rows=[];for(const q of requests) rows.push((await tx.query(q.text,q.values)).rows);return rows;});}};
  for (const [code,consent] of [['abcdefghijk2',true],['abcdefghijk3',false]]) {
    await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone) VALUES ($1,'sender@example.test','recipient@example.test',now(),'Asia/Taipei')",[code]);
    await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,'Asia/Taipei',$2,now())",[code,consent]);
  }
  const calls=[]; const provider=async message=>{calls.push(message);}; const now=new Date('2026-12-19T10:30:00Z');
  assert.deepEqual(await runReminderBatch(client,provider,now),{queued:1,sent:1,unknown:0,nextCursor:null});
  assert.deepEqual(await runReminderBatch(client,provider,now),{queued:0,sent:0,unknown:0,nextCursor:null});
  assert.equal(calls.length,1); assert.equal(calls[0].code,'abcdefghijk2');
  await db.query("INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status) VALUES ('abcdefghijk2','sender_done',0,'queued')");
  assert.equal((await runReminderBatch(client,provider,new Date('2026-11-24T01:00:00Z'))).sent,1);
  assert.equal(calls[1].to,'sender@example.test');
  assert.equal(calls[1].kind,'sender_done');
});
