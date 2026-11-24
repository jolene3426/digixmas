import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { isDayOpen } from '../src/lib/progress.ts';
import { recipientDays } from '../src/lib/recipient-view.ts';
import { applyMigration } from '../db/apply-migration.mjs';
import { createCalendarTransaction } from '../src/lib/gift-store.ts';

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
  const contents = [{ day: 1, text: 'unlocked-text', media_url: null }, { day: 2, text: 'FUTURE-TEXT', media_url: 'https://example.invalid/PRIVATE-MEDIA' }];
  const progress = { opens: [], hung: [] };
  const view = recipientDays(days, contents, progress, new Date('2026-12-19T04:00:00Z'), 'Asia/Taipei', false);
  assert.equal(view[0].text, 'unlocked-text');
  assert.deepEqual({ type: view[1].type, style: view[1].style, text: view[1].text, mediaUrl: view[1].mediaUrl }, { type: null, style: null, text: null, mediaUrl: null });
  assert.doesNotMatch(JSON.stringify(view), /FUTURE|PRIVATE-MEDIA/);
  const later = recipientDays(days, contents, progress, new Date('2026-12-20T04:00:00Z'), 'Asia/Taipei', false);
  assert.equal(later[1].text, 'FUTURE-TEXT');
  assert.equal(later[1].mediaUrl, null);
  const preview = recipientDays(days, contents, progress, new Date('2026-12-25T04:00:00Z'), 'Asia/Taipei', true);
  assert.ok(preview.every(day => day.text === null && day.type === null && day.mediaUrl === null));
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
