import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { dispatchReminder } from '../src/lib/reminder-dispatch.ts';
import { createReminderRenderer } from '../src/lib/reminder-copy.ts';
import { unsubscribe, makeUnsubscribeToken } from '../src/lib/unsubscribe.ts';

const SECRET = 'local-only-not-real';
const ORIGIN = 'https://digi-xmas.com';
const copyJson = readFileSync(new URL('../docs/reminder-copy-sample.json', import.meta.url), 'utf8');
const MIGRATIONS = [
  '001_init.sql', '003_fix_gift_code_check.sql', '009_reminder_outbox.sql',
  '010_sender_reminder_preference.sql', '011_sender_confirmation.sql',
  '020_recipient_confirmation.sql', '025_reminder_language.sql',
];

const CODE = 'abcdefghij2p';
// Postgres 真的存到微秒；舊寫法在這裡就被 toISOString() 截成 .123，退訂永遠比不中
const CONSENT = '2026-12-18T10:00:00.123456Z';

async function fresh() {
  const db = new PGlite();
  for (const name of MIGRATIONS) {
    await db.exec(readFileSync(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8'));
  }
  return db;
}

function tokenFromMail(mail) {
  const match = /token=([A-Za-z0-9_\-.]+)/.exec(mail.text) ?? /token=([A-Za-z0-9_\-.]+)/.exec(mail.html);
  return match ? decodeURIComponent(match[1]) : '';
}

function payloadOf(token) {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
}

async function seed(db, kind, day, language) {
  await db.query(`INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,recipient_name,sender_name,completed_at)
    VALUES ($1,'alice@example.test','bob@example.test','Bob','Alice',now())`, [CODE]);
  await db.query(`INSERT INTO digixmas.recipient_settings (gift_code,email_consent,consent_at,timezone)
    VALUES ($1,true,$2,'Asia/Taipei')`, [CODE, CONSENT]);
  await db.query(`INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status,language)
    VALUES ($1,$2,$3,'queued',$4)`, [CODE, kind, day, language]);
}

async function dispatchAndCatch(db, kind, day, now) {
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows };
  const render = createReminderRenderer(copyJson, ORIGIN, SECRET);
  const caught = [];
  const result = await dispatchReminder(client, CODE, kind, day, now, async reminder => {
    caught.push({ reminder, mail: render(reminder) });
  });
  return { client, caught, result };
}

test('early confirmation mail keeps microsecond consent_at so its unsubscribe link works', async t => {
  const db = await fresh(); t.after(() => db.close());
  await seed(db, 'recipient_confirm', 0, 'zh');
  const { client, caught, result } = await dispatchAndCatch(db, 'recipient_confirm', 0, new Date('2026-12-01T04:00:00Z'));

  assert.equal(result, 'sent');
  assert.equal(caught.length, 1);
  // 資料庫離開前就該是六位小數，不能靠後續補救
  assert.match(String(caught[0].reminder.consentAt), /\.123456/);

  const token = tokenFromMail(caught[0].mail);
  assert.ok(token, 'mail must carry an unsubscribe link');
  assert.match(payloadOf(token).consentAt, /\.123456Z$/);

  assert.equal(await unsubscribe(client, token, SECRET), true);
  const row = (await db.query('SELECT email_consent,revoked_at FROM digixmas.recipient_settings WHERE gift_code=$1', [CODE])).rows[0];
  assert.equal(row.email_consent, false);
  assert.notEqual(row.revoked_at, null);
});

test('scheduled reminder mail keeps microsecond consent_at and an old link cannot cancel a renewed opt-in', async t => {
  const db = await fresh(); t.after(() => db.close());
  await seed(db, 'start', 1, 'en');
  const { client, caught, result } = await dispatchAndCatch(db, 'start', 1, new Date('2026-12-19T10:35:00Z'));

  assert.equal(result, 'sent');
  const oldToken = tokenFromMail(caught[0].mail);
  assert.match(payloadOf(oldToken).consentAt, /\.123456Z$/);
  assert.equal(await unsubscribe(client, oldToken, SECRET), true);

  const renewed = '2026-12-19T09:30:00.654321Z';
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=true,revoked_at=NULL,consent_at=$1 WHERE gift_code=$2', [renewed, CODE]);

  assert.equal(await unsubscribe(client, oldToken, SECRET), false);
  assert.equal((await db.query('SELECT email_consent FROM digixmas.recipient_settings WHERE gift_code=$1', [CODE])).rows[0].email_consent, true);
  assert.equal(await unsubscribe(client, makeUnsubscribeToken(CODE, renewed, SECRET), SECRET), true);
});
