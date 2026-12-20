import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { isDayOpen } from '../src/lib/progress.ts';
import { recipientDays } from '../src/lib/recipient-view.ts';
import { applyMigration } from '../db/apply-migration.mjs';
import { createCalendarTransaction } from '../src/lib/gift-store.ts';
import { acknowledgeSubmission, closeSubmission, expireSubmission, registerSubmission, readSubmission, finalizeSubmission } from '../src/lib/submission-store.ts';

test('recipient local midnight uses server time and rejects invalid dates and zones', () => {
  const instant = new Date('2026-12-19T16:00:00.000Z');
  assert.equal(isDayOpen(2, instant, 'Asia/Taipei'), true);
  assert.equal(isDayOpen(2, new Date(instant.getTime() - 1), 'Asia/Taipei'), false);
  assert.equal(isDayOpen(2, instant, 'America/Los_Angeles'), false);
  assert.equal(isDayOpen(2, instant, 'Mars/Olympus'), false);
  assert.equal(isDayOpen(0, instant, 'UTC'), false);
  assert.equal(isDayOpen(1.5, instant, 'UTC'), false);
});

test('recipient response never includes future content, type, style or private media URL', () => {
  const days = [{ day: 1, type: 'letter', style: 'open-style', hung_date: null }, { day: 2, type: 'photo', style: 'FUTURE-STYLE', hung_date: null }];
  const contents = [{ day: 1, text: 'unlocked-text', media_url: null, details: { signature: 'Sender' } }, { day: 2, text: 'FUTURE-TEXT', media_url: 'https://example.invalid/PRIVATE-MEDIA', details: { signature: 'FUTURE-SIGNATURE' } }];
  const progress = { opens: [], hung: [] };
  const view = recipientDays(days, contents, progress, new Date('2026-12-19T04:00:00Z'), 'Asia/Taipei', false);
  assert.equal(view[0].text, 'unlocked-text');
  assert.equal(view[0].details.signature, 'Sender');
  assert.deepEqual({ type: view[1].type, style: view[1].style, text: view[1].text, mediaUrl: view[1].mediaUrl }, { type: null, style: null, text: null, mediaUrl: null });
  assert.doesNotMatch(JSON.stringify(view), /FUTURE|PRIVATE-MEDIA/);
  const later = recipientDays(days, contents, progress, new Date('2026-12-20T04:00:00Z'), 'Asia/Taipei', false);
  assert.equal(later[1].text, 'FUTURE-TEXT');
  assert.equal(later[1].mediaUrl, null);
  const preview = recipientDays(days, contents, progress, new Date('2026-12-25T04:00:00Z'), 'Asia/Taipei', true);
  assert.ok(preview.every(day => day.text === null && day.type === null && day.mediaUrl === null));
  const sender = recipientDays([{...days[0], hung_date: '2026-12-19'}], contents, { opens: [{ day: 1, opened_date: '2026-12-19' }] }, new Date('2026-12-20T04:00:00Z'), 'Asia/Taipei', true)[0];
  assert.deepEqual({opened: sender.opened, openedAt: sender.openedAt, hung: sender.hung, hangingAt: sender.hangingAt}, {opened: false, openedAt: null, hung: false, hangingAt: null});
});

test('004 preserves existing data while allowing the same recipient on multiple gifts', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const migrations = ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql'];
  for (const file of migrations) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email) VALUES ($1,$2,$3)', ['abcdefghijk2', 'sender-one@example.test', 'receiver@example.test']);
  await db.exec(readFileSync(new URL('../db/migrations/004_allow_multiple_received_calendars.sql', import.meta.url), 'utf8'));
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email) VALUES ($1,$2,$3)', ['abcdefghijk3', 'sender-two@example.test', 'receiver@example.test']);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE recipient_email=$1', ['receiver@example.test'])).rows[0].n, 2);
});

test('preview migration fails closed until a target host is deliberately configured', () => {
  const env = { PATH: process.env.PATH, VERCEL_ENV: 'preview', DATABASE_URL_UNPOOLED: 'postgresql://test:dummy@not-production.invalid/test' };
  const preview = spawnSync(process.execPath, ['db/deploy-migrate.mjs'], { env, encoding: 'utf8' });
  assert.equal(preview.status, 1);
  assert.match(preview.stderr, /未確認 Preview/);
  const production = spawnSync(process.execPath, ['db/deploy-migrate.mjs'], { env: { ...env, VERCEL_ENV: 'production' }, encoding: 'utf8' });
  assert.equal(production.status, 0);
  assert.match(production.stdout, /不自動跑/);
});

test('failed migration rolls back the entire file and does not record it', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE SCHEMA digixmas; CREATE TABLE digixmas.migrations (name text primary key); CREATE TABLE digixmas.sample (id int primary key)');
  const client = { transaction: build => {
    const requests = build({ query: (text, values = []) => ({ text, values }) });
    return db.transaction(async tx => { for (const request of requests) await tx.query(request.text, request.values); });
  } };
  await assert.rejects(() => applyMigration(client, 'failed.sql', 'INSERT INTO digixmas.sample VALUES (1); INSERT INTO digixmas.sample VALUES (1);'));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.sample')).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.migrations')).rows[0].n, 0);
  await applyMigration(client, 'success.sql', 'INSERT INTO digixmas.sample VALUES (1);');
  assert.equal((await db.query('SELECT name FROM digixmas.migrations')).rows[0].name, 'success.sql');
});

test('calendar and all seven gifts commit together without a recoverable draft', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql']) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const input = { senderEmail: 'sender@example.test', recipientName: 'Friend', days: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, type: 'letter', text: `test ${i + 1}` })) };
  const client = fail => ({ transaction: build => {
    const requests = build({ query: (text, params = []) => ({ text, params }) });
    return db.transaction(async tx => {
      for (const request of requests) {
        if (fail && request.text.includes('gift_content') && request.params[1] === 7) throw new Error('simulated write failure');
        await tx.query(request.text, request.params);
      }
    });
  } });
  await assert.rejects(() => createCalendarTransaction(client(true), 'abcdefghijk2', input), /simulated write failure/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gift_days')).rows[0].n, 0);
  await createCalendarTransaction(client(false), 'abcdefghijk2', input);
  assert.ok((await db.query('SELECT completed_at FROM digixmas.gifts WHERE gift_code=$1', ['abcdefghijk2'])).rows[0].completed_at);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gift_days')).rows[0].n, 7);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gift_content')).rows[0].n, 7);
});

test('one registered submission commits seven gifts once and rejects other owners and changed content', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ['001_init.sql', '002_progress_view.sql', '003_fix_gift_code_check.sql', '004_allow_multiple_received_calendars.sql', '005_submission_state.sql', '006_private_media.sql', '007_media_cleanup.sql', '008_media_digest.sql', '009_reminder_outbox.sql','010_sender_reminder_preference.sql','011_sender_confirmation.sql','012_media_retention.sql','013_submission_failure_reason.sql','014_account_profiles.sql','021_promo_codes.sql','022_promo_redemptions.sql','023_account_quotas.sql','025_reminder_language.sql','026_flexible_countdown.sql','027_claim_based_countdown.sql']) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  }
  await db.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ('alice@example.test','Alice')");
  const client = {
    query: async (text, values = []) => (await db.query(text, values)).rows,
    transaction: build => {
      const requests = build({ query: (text, values = []) => ({ text, values }) });
      return db.transaction(async tx => { for (const request of requests) await tx.query(request.text, request.values); });
    },
  };
  const code = 'abcdefghijk2';
  assert.equal(await registerSubmission(client, 'alice@example.test', code), true);
  assert.equal(await registerSubmission(client, 'alice@example.test', code), true);
  assert.equal(await registerSubmission(client, 'bob@example.test', code), false);
  const payload = { idempotencyKey: code, timezone: 'Asia/Taipei', recipientName: 'Friend', gifts: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, date: `2026-12-${19 + i}`, content: i === 0 ? { kind: 'letter', note: 'private message' } : { kind: 'snow' } })) };
  const attempts = await Promise.all([finalizeSubmission(client, 'alice@example.test', payload, 'local-key'), finalizeSubmission(client, 'alice@example.test', payload, 'local-key')]);
  assert.ok(attempts.every(result => result.status === 201 && result.giftCode === code));
  assert.equal((await finalizeSubmission(client, 'bob@example.test', payload, 'local-key')).status, 404);
  assert.equal((await finalizeSubmission(client, 'alice@example.test', { ...payload, recipientName: 'Changed' }, 'local-key')).status, 409);
  const styledCode = 'abcdefghijk9';
  // This account already spent its one free calendar; grant a second credit.
  // The caller reads the total allowance (plan 1 + bonus 1 = 2) and passes it
  // in; registerSubmission no longer re-adds the bonus itself.
  await db.query("INSERT INTO digixmas.account_quotas (email, bonus_calendars, source) VALUES ('alice@example.test', 1, 'admin')");
  assert.equal(await registerSubmission(client, 'alice@example.test', styledCode, { baseLimit: 2, exempt: false }), true);
  const styled = structuredClone(payload); styled.idempotencyKey = styledCode; styled.gifts[0].content.paper = 3;
  // Total allowance is 2; alice has spent 1, so exactly one more may be sent.
  const allowed = { baseLimit: 2, exempt: false };
  assert.equal((await finalizeSubmission(client, 'alice@example.test', styled, 'local-key', allowed)).status, 201);
  assert.equal((await finalizeSubmission(client, 'alice@example.test', styled, 'local-key', allowed)).status, 201);
  assert.equal((await db.query('SELECT details FROM digixmas.gift_content WHERE gift_code=$1 AND day=1',[styledCode])).rows[0].details.paper, 3);
  styled.gifts[0].content.paper = 2;
  assert.equal((await finalizeSubmission(client, 'alice@example.test', styled, 'local-key', allowed)).status, 409);
  assert.equal((await readSubmission(client, 'alice@example.test', code)).status, 'succeeded');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE gift_code=$1', [code])).rows[0].n, 1);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM digixmas.reminder_outbox WHERE gift_code=$1 AND kind='sender_done'", [code])).rows[0].n, 0);
  assert.equal((await db.query('SELECT sender_timezone FROM digixmas.gifts WHERE gift_code=$1', [code])).rows[0].sender_timezone, 'Asia/Taipei');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gift_days WHERE gift_code=$1', [code])).rows[0].n, 7);
  const raw = (await db.query('SELECT * FROM digixmas.submissions WHERE gift_code=$1', [code])).rows[0];
  assert.doesNotMatch(JSON.stringify(raw), /private message|Friend/);
  const invalid = structuredClone(payload);
  invalid.gifts[0].content['PRIVATE-SECRET-AS-KEY'] = 'x';
  const failed = await finalizeSubmission(client, 'alice@example.test', invalid, 'local-key');
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE-SECRET-AS-KEY/);
  const failedCode = 'abcdefghijk3';
  // alice has now completed 2 calendars; one more admin credit makes 3 total,
  // so this submission is within quota and the fault injection below is what
  // aborts it (not the allowance guard).
  await db.query("INSERT INTO digixmas.account_quotas (email, bonus_calendars, source) VALUES ('alice@example.test', 1, 'admin')");
  const room3 = { baseLimit: 3, exempt: false };
  await registerSubmission(client, 'alice@example.test', failedCode, room3);
  const retryPayload = { ...payload, idempotencyKey: failedCode };
  const fault = { ...client, transaction: build => {
    const requests = build({ query: (text, values = []) => ({ text, values }) });
    return db.transaction(async tx => {
      for (const request of requests) {
        if (request.text.includes('gift_content') && request.values[1] === 7) throw new Error('simulated failure');
        await tx.query(request.text, request.values);
      }
    });
  } };
  await assert.rejects(() => finalizeSubmission(fault, 'alice@example.test', retryPayload, 'local-key', room3), /simulated failure/);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE gift_code=$1', [failedCode])).rows[0].n, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.reminder_outbox WHERE gift_code=$1', [failedCode])).rows[0].n, 0);
  assert.equal((await readSubmission(client, 'alice@example.test', failedCode)).status, 'preparing');
  assert.equal((await finalizeSubmission(client, 'alice@example.test', retryPayload, 'local-key', room3)).status, 201);
  const expiredCode = 'abcdefghijk4';
  await db.query("INSERT INTO digixmas.account_quotas (email, bonus_calendars, source) VALUES ('alice@example.test', 1, 'admin')");
  // alice has completed 3 now; this fourth credit keeps registration within
  // the allowance so the expiry path below is what the test exercises.
  const room4 = { baseLimit: 4, exempt: false };
  assert.equal(await registerSubmission(client, 'alice@example.test', expiredCode, room4), true);
  assert.equal(await acknowledgeSubmission(client, 'alice@example.test', expiredCode), 'not-terminal');
  assert.equal(await expireSubmission(client, 'bob@example.test', expiredCode), null);
  await db.query("UPDATE digixmas.submissions SET expires_at = now() - interval '1 second' WHERE gift_code = $1", [expiredCode]);
  const expiredPayload = { ...payload, idempotencyKey: expiredCode };
  assert.equal((await finalizeSubmission(client, 'alice@example.test', expiredPayload, 'local-key')).status, 422);
  assert.equal((await readSubmission(client, 'alice@example.test', expiredCode)).status, 'failed');
  assert.equal(await acknowledgeSubmission(client, 'bob@example.test', expiredCode), 'not-found');
  assert.equal(await acknowledgeSubmission(client, 'alice@example.test', expiredCode), 'ok');
  assert.equal((await finalizeSubmission(client, 'alice@example.test', expiredPayload, 'local-key')).status, 422);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE gift_code=$1', [expiredCode])).rows[0].n, 0);
  const closedCode = 'abcdefghijk5';
  await registerSubmission(client, 'alice@example.test', closedCode, room4);
  assert.equal(await closeSubmission(client, 'bob@example.test', closedCode), null);
  assert.equal((await closeSubmission(client, 'alice@example.test', closedCode)).failureReason, 'submission-closed');
  assert.equal((await finalizeSubmission(client, 'alice@example.test', { ...payload, idempotencyKey: closedCode }, 'local-key')).error, 'submission-closed');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE gift_code=$1', [closedCode])).rows[0].n, 0);
  const raceCode = 'abcdefghijk6';
  assert.equal(await registerSubmission(client, 'alice@example.test', raceCode, room4), true);
  const [closed, submitted] = await Promise.all([closeSubmission(client, 'alice@example.test', raceCode), finalizeSubmission(client, 'alice@example.test', { ...payload, idempotencyKey: raceCode }, 'local-key', room4)]);
  const final = await readSubmission(client, 'alice@example.test', raceCode);
  const count = (await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE gift_code=$1', [raceCode])).rows[0].n;
  assert.ok((final.status === 'failed' && count === 0 && submitted.status === 422 && closed.status === 'failed') || (final.status === 'succeeded' && count === 1 && submitted.status === 201));
});
