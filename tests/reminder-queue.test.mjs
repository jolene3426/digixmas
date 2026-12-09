import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { queueDueReminders } from '../src/lib/reminder-queue.ts';

test('reminder queue enforces consent, local time, daily deduplication and catchup limit', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql', '008_media_digest.sql', '009_reminder_outbox.sql','010_sender_reminder_preference.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => { const requests = build({ query: (text, values = []) => ({ text, values }) }); return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; }); },
  };
  const code = 'abcdefghijk2';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone) VALUES ($1,'sender@example.test','recipient@example.test',now(),'Asia/Taipei')", [code]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent) VALUES ($1,'Asia/Taipei',false)", [code]);
  const at = date => new Date(`2026-12-${date}Z`);
  assert.equal(await queueDueReminders(client, code, at('19T10:30:00')), 0);
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=true WHERE gift_code=$1', [code]);
  assert.equal(await queueDueReminders(client, code, at('19T10:29:00')), 0);
  const parallel = await Promise.all([queueDueReminders(client, code, at('19T10:30:00')), queueDueReminders(client, code, at('19T10:30:00'))]);
  assert.equal(parallel[0] + parallel[1], 1);
  assert.equal(await queueDueReminders(client, code, at('20T10:30:00')), 1);
  assert.equal(await queueDueReminders(client, code, at('21T10:30:00')), 1);
  assert.equal(await queueDueReminders(client, code, at('22T10:30:00')), 0);
  assert.equal(await queueDueReminders(client, code, at('25T10:30:00')), 1);
  assert.equal(await queueDueReminders(client, code, at('25T10:30:00')), 0);
  assert.deepEqual((await db.query('SELECT kind FROM digixmas.reminder_outbox WHERE gift_code=$1 ORDER BY created_at,kind', [code])).rows.map(row => row.kind).sort(), ['catchup', 'catchup', 'final', 'start']);
});

test('same-day new consent can requeue a cancelled reminder without reviving sent reminders', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`,import.meta.url),'utf8'));
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows,transaction:build=>{const requests=build({query:(text,values=[])=>({text,values})});return db.transaction(async tx=>{const out=[];for(const q of requests) out.push((await tx.query(q.text,q.values)).rows);return out;});}};
  const code='abcdefghijk2', now=new Date('2026-12-19T10:30:00Z');
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,'sender@example.test','recipient@example.test',now())",[code]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,'Asia/Taipei',true,now())",[code]);
  assert.equal(await queueDueReminders(client,code,now),1);
  await db.query("UPDATE digixmas.reminder_outbox SET status='cancelled',updated_at=now() WHERE gift_code=$1",[code]);
  assert.equal(await queueDueReminders(client,code,now),0);
  await db.query("UPDATE digixmas.recipient_settings SET email_consent=true,consent_at=(SELECT updated_at FROM digixmas.reminder_outbox WHERE gift_code=$1) WHERE gift_code=$1",[code]);
  assert.equal(await queueDueReminders(client,code,now),1);
  await db.query("UPDATE digixmas.reminder_outbox SET status='sent' WHERE gift_code=$1",[code]);
  assert.equal(await queueDueReminders(client,code,now),0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.reminder_outbox WHERE gift_code=$1',[code])).rows[0].n,1);
});

test('queued reminders carry the language each side actually picked', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','020_recipient_confirmation.sql','025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => { const requests = build({ query: (text, values = []) => ({ text, values }) }); return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; }); },
  };
  const at = d => new Date(`2026-12-${d}Z`);

  // Recipient chose English, sender chose Chinese.
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone,sender_language,sender_reminders_enabled) VALUES ('abcdefghijk2','sender@example.test','recipient@example.test',now(),'Asia/Taipei','zh',true)", []);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,language) VALUES ('abcdefghijk2','America/Los_Angeles',true,'en')", []);
  await queueDueReminders(client, 'abcdefghijk2', at('19T10:30:00'));
  const en = (await db.query("SELECT language FROM digixmas.reminder_outbox WHERE gift_code='abcdefghijk2'")).rows.map(r => r.language);
  assert.deepEqual(en, ['en']);

  // Recipient never picked a language → falls back to Chinese.
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone,sender_reminders_enabled) VALUES ('abcdefghijk3','sender@example.test','third@example.test',now(),'Asia/Taipei',true)", []);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent) VALUES ('abcdefghijk3','Asia/Taipei',true)", []);
  await queueDueReminders(client, 'abcdefghijk3', at('19T10:30:00'));
  assert.equal((await db.query("SELECT language FROM digixmas.reminder_outbox WHERE gift_code='abcdefghijk3'")).rows[0].language, 'zh');

  // A sender reminder (sender_unbound) follows the sender's own language, not the recipient's.
  await db.query("UPDATE digixmas.gifts SET sender_language='en' WHERE gift_code='abcdefghijk2'", []);
  await db.query("DELETE FROM digixmas.reminder_outbox WHERE gift_code='abcdefghijk2'", []);
  await queueDueReminders(client, 'abcdefghijk2', at('19T10:30:00'));
  await db.query("UPDATE digixmas.gifts SET recipient_email=NULL WHERE gift_code='abcdefghijk2'", []);
  await queueDueReminders(client, 'abcdefghijk2', at('21T10:30:00'));
  const rows = (await db.query("SELECT kind,language FROM digixmas.reminder_outbox WHERE gift_code='abcdefghijk2' AND kind='sender_unbound'")).rows;
  assert.equal(rows.length, 1, 'sender_unbound should be queued once the recipient is unbound');
  assert.equal(rows[0].language, 'en', 'sender reminder uses the sender language');
});
