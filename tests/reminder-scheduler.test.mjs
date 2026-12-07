import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { runReminderScheduler } from '../src/lib/reminder-scheduler.ts';
import { consumeReminderSchedule } from '../src/lib/reminder-schedule-consumer.ts';
import { handleReminderQueue } from '../src/lib/reminder-queue-consumer.ts';

test('scheduled scan resumes across pages, failures, and stale leases', async t => {
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-10T00:00:00Z')});
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','014_account_profiles.sql','018_reminder_scheduler_checkpoint.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows, transaction: build => {
    const requests = build({ query: (text, values = []) => ({ text, values }) });
    return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
  } };
  const codes = ['abcdefghijk2', 'abcdefghijk3', 'abcdefghijk4'];
  for (const code of codes) {
    await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone) VALUES ($1,'fake@example.test','recipient@example.test',now(),'Asia/Taipei')", [code]);
    await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,'Asia/Taipei',true,now())", [code]);
    await db.query("INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status,language) VALUES ($1,'recipient_confirm',0,'queued','en')", [code]);
  }
  const calls = [];
  const provider = async reminder => { calls.push(reminder.code); };
  const first = await runReminderScheduler(client, provider, 1);
  assert.equal(first.status, 'continuation-required');
  assert.equal(first.processed, 1);
  assert.deepEqual(calls, [codes[0]]);
  await db.query("UPDATE digixmas.reminder_scheduler_checkpoint SET lease_token='other',lease_until=now()+interval '90 seconds'");
  assert.equal((await runReminderScheduler(client, provider, 1)).status, 'busy');
  await db.query("UPDATE digixmas.reminder_scheduler_checkpoint SET lease_until=now()-interval '1 second'");
  const failure = { ...client, query: async (text, values) => {
    if (text.startsWith('SELECT gift_code FROM digixmas.gifts WHERE completed_at')) throw new Error('simulated database interruption');
    return client.query(text, values);
  } };
  await assert.rejects(runReminderScheduler(failure, provider, 1), /simulated database interruption/);
  assert.equal((await db.query('SELECT cursor FROM digixmas.reminder_scheduler_checkpoint')).rows[0].cursor, codes[0]);
  const events = [];
  await assert.rejects(consumeReminderSchedule(() => runReminderScheduler(client, provider, 1), event => events.push(event)), /reminder-scan-incomplete/);
  await handleReminderQueue(client, provider, event => events.push(event));
  assert.deepEqual(events, ['reminder-scan-complete']);
  assert.deepEqual(calls, codes);
  assert.equal((await db.query('SELECT cursor FROM digixmas.reminder_scheduler_checkpoint')).rows[0].cursor, null);
  await runReminderScheduler(client, provider, 20_000);
  assert.deepEqual(calls, codes);
});

test('scheduled scan reaches beyond the first 100 gifts', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','018_reminder_scheduler_checkpoint.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows, transaction: build => {
    const requests = build({ query: (text, values = []) => ({ text, values }) });
    return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
  } };
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  for (let i = 0; i < 105; i++) {
    const code = 'aaaaaaaaaa' + alphabet[Math.floor(i / alphabet.length)] + alphabet[i % alphabet.length];
    await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,completed_at,sender_timezone,sender_reminders_enabled) VALUES ($1,'fake@example.test',now(),'Asia/Taipei',false)", [code]);
  }
  let count = 0, result;
  do { result = await runReminderScheduler(client, async () => { throw new Error('no email expected'); }); count += result.processed; } while (result.status === 'continuation-required');
  assert.equal(result.status, 'complete');
  assert.equal(count, 105);
});
