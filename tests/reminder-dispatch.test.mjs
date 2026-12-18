import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { queueDueReminders } from '../src/lib/reminder-queue.ts';
import { dispatchReminder } from '../src/lib/reminder-dispatch.ts';
import { createResendProvider } from '../src/lib/resend-provider.ts';

test('dispatch rechecks consent and opening, prevents duplicates and keeps uncertain outcomes', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows, transaction: build => { const requests = build({ query: (text, values = []) => ({ text, values }) }); return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; }); } };
  const code = 'abcdefghijk2';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,sender_timezone) VALUES ($1,'sender@example.test','recipient@example.test',now(),'Asia/Taipei')", [code]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,'America/Los_Angeles',true,now())", [code]);
  const now = day => new Date(`2026-12-${day}T10:30:00Z`);
  const calls = [];
  const provider = async reminder => { calls.push(reminder); };
  assert.equal(await queueDueReminders(client, code, now('19')), 1);
  assert.equal(await dispatchReminder(client, code, 'start', 1, new Date('2026-12-19T10:29:00Z'), provider), 'missing');
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=false WHERE gift_code=$1', [code]);
  assert.equal(await dispatchReminder(client, code, 'start', 1, now('19'), provider), 'cancelled');
  assert.equal(calls.length, 0);
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=true WHERE gift_code=$1', [code]);
  await db.query("UPDATE digixmas.reminder_outbox SET status='queued' WHERE gift_code=$1 AND kind='start'", [code]);
  assert.equal(await dispatchReminder(client, code, 'start', 1, new Date('2026-12-19T10:30:00Z'), provider), 'sent');
  calls.length = 0;
  assert.equal(await queueDueReminders(client, code, now('20')), 1);
  await db.query('INSERT INTO digixmas.opens (gift_code,day,opened_date) VALUES ($1,1,current_date)', [code]);
  assert.equal(await dispatchReminder(client, code, 'catchup', 2, now('20'), provider), 'cancelled');
  assert.equal(calls.length, 0);
  assert.equal(await queueDueReminders(client, code, now('21')), 1);
  const parallel = await Promise.all([dispatchReminder(client, code, 'catchup', 3, now('21'), provider), dispatchReminder(client, code, 'catchup', 3, now('21'), provider)]);
  assert.equal(parallel.filter(result => result === 'sent').length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, 'recipient@example.test');
  assert.equal(calls[0].idempotencyKey, `digixmas/${code}/catchup/3`);
  assert.equal(await queueDueReminders(client, code, now('25')), 1);
  assert.equal(await dispatchReminder(client, code, 'final', 7, now('25'), async () => { throw new Error('simulated timeout'); }), 'unknown');
  assert.equal(await dispatchReminder(client, code, 'final', 7, now('25'), provider), 'missing');
  assert.equal((await db.query("SELECT status FROM digixmas.reminder_outbox WHERE gift_code=$1 AND kind='final'", [code])).rows[0].status, 'unknown');
  const senderCode = 'abcdefghijk3';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,completed_at,sender_timezone,sender_reminders_enabled) VALUES ($1,'sender@example.test',now(),'America/Los_Angeles',true)", [senderCode]);
  await db.query("INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status) VALUES ($1,'sender_unbound',0,'queued')", [senderCode]);
  assert.equal(await dispatchReminder(client, senderCode, 'sender_unbound', 0, new Date('2026-12-21T10:29:00Z'), provider), 'missing');
  assert.equal(await dispatchReminder(client, senderCode, 'sender_unbound', 0, new Date('2026-12-21T10:30:00Z'), provider), 'sent');
});

test('mail adapter passes a stable idempotency key to a fake provider only', async () => {
  const requests = [];
  const provider = createResendProvider({ apiKey: 'test-key', from: 'sender@example.test', replyTo: 'reply@example.test', render: () => ({ subject: 'test', html: '<p>test</p>', text: 'test', from: 'Alice 的聖誕禮物 <sender@example.test>', replyTo: 'reply@example.test' }), request: async (url, options) => { requests.push({ url, options }); return Response.json({ id: 'fake-id' }); } });
  await provider({ code: 'abcdefghijk2', kind: 'start', day: 1, to: 'recipient@example.test', idempotencyKey: 'local-key', consentAt: null });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.headers['Idempotency-Key'], 'local-key');
  const body = JSON.parse(requests[0].options.body);
  assert.deepEqual(body.to, ['recipient@example.test']);
  assert.equal(body.reply_to, 'reply@example.test');
  assert.equal(body.from, 'Alice 的聖誕禮物 <sender@example.test>');
  assert.equal(body.text, 'test');
});

test('adapter refuses copy without a plain-text part or a display name', async () => {
  for (const copy of [{ subject: 'test', html: '<p>test</p>', from: 'X <a@b.test>', replyTo: 'r@b.test' }, { subject: 'test', html: '<p>test</p>', text: 'test', replyTo: 'r@b.test' }]) {
    const provider = createResendProvider({ apiKey: 'test-key', from: 'sender@example.test', replyTo: 'reply@example.test', render: () => copy, request: async () => assert.fail('must not call Resend') });
    await assert.rejects(() => provider({ code: 'abcdefghijk2', kind: 'start', day: 1, to: 'recipient@example.test', idempotencyKey: 'local-key', consentAt: null }), /Missing approved mail copy/);
  }
});

test('flexible reminders follow the saved mode and recipient date across December 19', async t => {
  const db = new PGlite(); t.after(() => db.close());
  for (const file of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','007_media_cleanup.sql','008_media_digest.sql','009_reminder_outbox.sql','010_sender_reminder_preference.sql','020_recipient_confirmation.sql' ,'025_reminder_language.sql','026_flexible_countdown.sql','027_claim_based_countdown.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows, transaction: build => { const requests = build({ query: (text, values = []) => ({ text, values }) }); return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; }); } };

  for (const [suffix, start, flexible] of [['2',19,true], ['3',21,true], ['4',19,false], ['5',15,true]]) {
    const code = 'abcdefghijk' + suffix;
    await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at,allow_early_start) VALUES ($1,'s@example.test','r@example.test',now(),$2)", [code, flexible]);
    await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at,start_date) VALUES ($1,'Pacific/Kiritimati',true,now(),$2)", [code, flexible ? '2026-12-' + start : null]);
    // At 18:30 Taipei, Kiritimati is already on the next calendar day.
    for (const [kind, day] of [['start',1], ['final',7]]) {
      const now = new Date(Date.UTC(2026,11,start + day - 1 - Number(flexible),10,30));
      assert.equal(await queueDueReminders(client, code, now), 1);
      const calls = [];
      assert.equal(await dispatchReminder(client, code, kind, day, now, async mail => calls.push(mail)), 'sent');
      assert.equal(Boolean(calls[0].early), flexible);
      assert.equal(await queueDueReminders(client, code, now), 0);
    }
  }
});
