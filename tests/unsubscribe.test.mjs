import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { makeUnsubscribeToken, unsubscribe } from '../src/lib/unsubscribe.ts';
import { saveSettingsWithQuery } from '../src/lib/recipient-settings.ts';

test('unsubscribe requires an authentic token for the current consent', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/003_fix_gift_code_check.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/009_reminder_outbox.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/010_sender_reminder_preference.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/011_sender_confirmation.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/020_recipient_confirmation.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/025_reminder_language.sql', import.meta.url), 'utf8'));
  const code='abcdefghijk2', secret='local-only', first='2026-11-24T01:00:00.000Z', renewed='2026-11-24T02:00:00.000Z';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email) VALUES ($1,'sender@example.test')", [code]);
  await db.query('INSERT INTO digixmas.recipient_settings (gift_code,email_consent,consent_at) VALUES ($1,true,$2)', [code,first]);
  const client={ query:async (text,values=[]) => (await db.query(text,values)).rows };
  const token=makeUnsubscribeToken(code,first,secret);
  await saveSettingsWithQuery(client.query,code,{emailConsent:true});
  assert.equal(new Date((await db.query('SELECT consent_at FROM digixmas.recipient_settings WHERE gift_code=$1',[code])).rows[0].consent_at).toISOString(),first);
  assert.equal(await unsubscribe(client,token+'x',secret),false);
  assert.equal(await unsubscribe(client,token,'wrong-key'),false);
  assert.equal((await db.query('SELECT email_consent FROM digixmas.recipient_settings WHERE gift_code=$1',[code])).rows[0].email_consent,true);
  assert.equal(await unsubscribe(client,token,secret),true);
  assert.equal(await unsubscribe(client,token,secret),false);
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=true,consent_at=$1 WHERE gift_code=$2',[renewed,code]);
  assert.equal(await unsubscribe(client,token,secret),false);
  assert.equal(await unsubscribe(client,makeUnsubscribeToken(code,renewed,secret),secret),true);
  const senderToken=makeUnsubscribeToken(code,null,secret);
  assert.equal(await unsubscribe(client,senderToken,secret),true);
  assert.equal((await db.query('SELECT sender_reminders_enabled FROM digixmas.gifts WHERE gift_code=$1',[code])).rows[0].sender_reminders_enabled,false);
  assert.equal(await unsubscribe(client,senderToken,secret),false);
});

// 2026-12 上線前發現：consent_at 在 Postgres 是微秒精度（…123456），
// 但退訂 token 曾用 new Date().toISOString() 打包，只留毫秒（…123），
// 導致 SQL 的 consent_at=$2 永遠比不中，使用者點「取消提醒」完全沒反應。
test('unsubscribe survives microsecond consent_at from the real mail path', async t => {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/003_fix_gift_code_check.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/009_reminder_outbox.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/migrations/020_recipient_confirmation.sql', import.meta.url), 'utf8'));
  const client = { query: async (text, values = []) => (await db.query(text, values)).rows };
  const code = 'abcdefghij2p', secret = 'local-only';
  const consentAt = '2026-12-18T10:00:00.123456Z';
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email) VALUES ($1,'sender@example.test')", [code]);
  await db.query('INSERT INTO digixmas.recipient_settings (gift_code,email_consent,consent_at) VALUES ($1,true,$2)', [code, consentAt]);

  // 資料庫真的存到微秒，且 ::text 拿到的原始字串也不會被截斷（這正是 dispatch 傳給 renderer 的值）
  const stored = (await db.query("SELECT to_char(consent_at AT TIME ZONE 'UTC','HH24:MI:SS.US') us, consent_at::text txt FROM digixmas.recipient_settings WHERE gift_code=$1", [code])).rows[0];
  assert.equal(stored.us, '10:00:00.123456');
  assert.match(String(stored.txt), /\.123456/);
  // 證明原本的寫法會壞：毫秒只剩三位，就再也比不上
  assert.ok(new Date(String(stored.txt)).toISOString().endsWith('.123Z'));

  const token = makeUnsubscribeToken(code, String(stored.txt), secret);
  // token 必須保留六位小數，否則比對會失敗
  const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  assert.match(payload.consentAt, /\.123456Z$/);

  assert.equal(await unsubscribe(client, token, secret), true);
  assert.equal((await db.query('SELECT email_consent FROM digixmas.recipient_settings WHERE gift_code=$1', [code])).rows[0].email_consent, false);

  // 重新訂閱後，舊連結不可取消新訂閱
  const renewed = '2026-12-19T09:30:00.654321Z';
  await db.query('UPDATE digixmas.recipient_settings SET email_consent=true,revoked_at=NULL,consent_at=$1 WHERE gift_code=$2', [renewed, code]);
  assert.equal(await unsubscribe(client, token, secret), false);
  assert.equal((await db.query('SELECT email_consent FROM digixmas.recipient_settings WHERE gift_code=$1', [code])).rows[0].email_consent, true);
  assert.equal(await unsubscribe(client, makeUnsubscribeToken(code, renewed, secret), secret), true);
});
