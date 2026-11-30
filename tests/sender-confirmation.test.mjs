import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { dispatchReminder } from '../src/lib/reminder-dispatch.ts';
import { configuredReminderProvider } from '../src/lib/reminder-provider-config.ts';

test('real reminder provider is disabled outside explicitly configured production', () => {
  const fake = { VERCEL_ENV: 'preview', REMINDER_EMAIL_ENABLED: 'true', RESEND_API_KEY: 'fake', RESEND_FROM: 'sender@example.test', RESEND_REPLY_TO: 'reply@example.test', REMINDER_COPY_JSON: '{}', APP_ORIGIN: 'https://example.test', AUTH_SECRET: 'fake' };
  assert.equal(configuredReminderProvider(fake), null);
  assert.equal(configuredReminderProvider({ ...fake, VERCEL_ENV: 'production', REMINDER_EMAIL_ENABLED: 'false' }), null);
  assert.equal(configuredReminderProvider({ ...fake, VERCEL_ENV: 'production', RESEND_API_KEY: '' }), null);
  assert.throws(() => configuredReminderProvider({ ...fake, VERCEL_ENV: 'production' }));
});

test('sender confirmation is claimed once, and an unknown send is not retried', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','003_fix_gift_code_check.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows };
  const code = 'abcdefghijk2';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,completed_at,sender_timezone) VALUES ($1,'sender@example.test',now(),'Asia/Taipei')", [code]);
  await db.query("INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status) VALUES ($1,'sender_done',0,'queued')", [code]);
  const calls = [];
  const provider = async reminder => { calls.push(reminder); };
  const results = await Promise.all([dispatchReminder(client, code, 'sender_done', 0, new Date(), provider), dispatchReminder(client, code, 'sender_done', 0, new Date(), provider)]);
  assert.equal(results.filter(result => result === 'sent').length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'sender@example.test');
  assert.equal(calls[0].idempotencyKey, `digixmas/${code}/sender_done/0`);
  await db.query("UPDATE digixmas.reminder_outbox SET status='queued' WHERE gift_code=$1 AND kind='sender_done'", [code]);
  assert.equal(await dispatchReminder(client, code, 'sender_done', 0, new Date(), async () => { throw new Error('simulated timeout'); }), 'unknown');
  assert.equal(await dispatchReminder(client, code, 'sender_done', 0, new Date(), provider), 'missing');
  assert.equal(calls.length, 1);
});
