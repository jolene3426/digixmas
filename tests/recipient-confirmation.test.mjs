import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {earlyConfirmationLanguage, saveSettingsWithQuery} from '../src/lib/recipient-settings.ts';
import {dispatchReminder} from '../src/lib/reminder-dispatch.ts';
import {configuredReminderProvider} from '../src/lib/reminder-provider-config.ts';
import {MailNotAcceptedError} from '../src/lib/resend-provider.ts';

test('only early opt-in gets a confirmation, using local calendar date', () => {
  const now = new Date('2026-12-18T16:00:00Z');
  assert.equal(earlyConfirmationLanguage(true,'en','America/Los_Angeles',now),'en');
  assert.equal(earlyConfirmationLanguage(true,'en','Asia/Taipei',now),undefined);
  assert.equal(earlyConfirmationLanguage(false,'zh','America/Los_Angeles',now),undefined);
});

test('confirmation is recorded after consent, sent once, and not revived by toggles', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','014_account_profiles.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url),'utf8'));
  const code='abcdefghijk2', client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,recipient_name,completed_at) VALUES ($1,'sender@example.test','recipient@example.test','Bob',now())",[code]);
  await db.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ('sender@example.test','Alice'),('recipient@example.test','Bob')");
  await saveSettingsWithQuery(client.query,code,{emailConsent:false});
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.reminder_outbox')).rows[0].n,0);
  await Promise.all([saveSettingsWithQuery(client.query,code,{emailConsent:true,timezone:'Asia/Taipei',confirmationLanguage:'en'}),saveSettingsWithQuery(client.query,code,{emailConsent:true,timezone:'Asia/Taipei',confirmationLanguage:'en'})]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.reminder_outbox')).rows[0].n,1);
  assert.equal(configuredReminderProvider({VERCEL_ENV:'preview',REMINDER_EMAIL_ENABLED:'true',REMINDER_TEST_RECIPIENTS:''}),null);
  const calls=[],provider=async value=>calls.push(value);
  const now=new Date('2026-12-10T00:00:00Z');
  const results=await Promise.all([dispatchReminder(client,code,'recipient_confirm',0,now,provider),dispatchReminder(client,code,'recipient_confirm',0,now,provider)]);
  assert.equal(results.filter(x=>x==='sent').length,1);
  assert.equal(calls.length,1); assert.equal(calls[0].to,'recipient@example.test');
  assert.equal(calls[0].idempotencyKey,`digixmas/${code}/recipient_confirm/0`);
  assert.equal(calls[0].language,'en'); assert.equal(calls[0].sender,'Alice'); assert.equal(calls[0].recipient,'Bob');
  await saveSettingsWithQuery(client.query,code,{emailConsent:false});
  await saveSettingsWithQuery(client.query,code,{emailConsent:true,confirmationLanguage:'zh'});
  assert.equal((await dispatchReminder(client,code,'recipient_confirm',0,now,provider)),'missing');
  assert.equal(calls.length,1);
});

test('provider rejection stays queued; uncertain delivery is never automatically retried', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','014_account_profiles.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url),'utf8'));
  const code='abcdefghijk2', client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,'sender@example.test','recipient@example.test',now())",[code]);
  await saveSettingsWithQuery(client.query,code,{emailConsent:true,timezone:'Asia/Taipei',confirmationLanguage:'zh'});
  const now=new Date('2026-12-10T00:00:00Z');
  await saveSettingsWithQuery(client.query,code,{emailConsent:false});
  assert.equal(await dispatchReminder(client,code,'recipient_confirm',0,now,async()=>assert.fail('revoked consent')),'missing');
  await saveSettingsWithQuery(client.query,code,{emailConsent:true,timezone:'Asia/Taipei',confirmationLanguage:'zh'});
  assert.equal(await dispatchReminder(client,code,'recipient_confirm',0,new Date('2026-12-19T00:00:00Z'),async()=>assert.fail('too late')),'missing');
  assert.equal(await dispatchReminder(client,code,'recipient_confirm',0,now,async()=>{throw new MailNotAcceptedError('rejected')}),'unknown');
  assert.equal((await db.query('SELECT status FROM digixmas.reminder_outbox')).rows[0].status,'queued');
  assert.equal(await dispatchReminder(client,code,'recipient_confirm',0,now,async()=>{throw new Error('timeout')}),'unknown');
  assert.equal((await db.query('SELECT status FROM digixmas.reminder_outbox')).rows[0].status,'unknown');
  assert.equal(await dispatchReminder(client,code,'recipient_confirm',0,now,async()=>assert.fail('must not retry unknown')),'missing');
});
