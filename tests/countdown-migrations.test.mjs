import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('026 then 027 preserve packed legacy calendars and allow a January finish', async t => {
  const db = new PGlite(); t.after(() => db.close());
  const apply = name => db.exec(readFileSync(new URL(`../db/migrations/${name}.sql`,import.meta.url),'utf8'));
  for (const name of ['001_init','003_fix_gift_code_check','004_allow_multiple_received_calendars']) await apply(name);
  const code='abcdefghijk2';
  await db.query("INSERT INTO digixmas.gifts(gift_code,sender_email,recipient_email,completed_at,bound_date) VALUES ($1,'s@example.test','r@example.test','2026-12-18T01:00:00Z','2026-12-19')",[code]);
  await db.query("INSERT INTO digixmas.recipient_settings(gift_code,timezone,email_consent) VALUES ($1,'Asia/Taipei',true)",[code]);
  await db.query("INSERT INTO digixmas.opens(gift_code,day,opened_date,from_email) VALUES ($1,1,'2026-12-19',true)",[code]);
  await db.query("INSERT INTO digixmas.gift_days(gift_code,day,type,hung_date) VALUES ($1,1,'letter','2026-12-19')",[code]);
  const snapshot = async () => (await db.query(`SELECT g.gift_code,g.recipient_email,g.completed_at,g.bound_date,s.timezone,s.email_consent,o.opened_date,o.from_email,d.hung_date
    FROM digixmas.gifts g JOIN digixmas.recipient_settings s USING(gift_code) JOIN digixmas.opens o USING(gift_code) JOIN digixmas.gift_days d USING(gift_code)`)).rows;
  const before=await snapshot();
  await apply('026_flexible_countdown');
  assert.deepEqual((await db.query('SELECT allow_early_start,start_date FROM digixmas.gifts JOIN digixmas.recipient_settings USING(gift_code)')).rows,[{allow_early_start:false,start_date:null}]);
  await assert.rejects(db.query("UPDATE digixmas.recipient_settings SET start_date='2026-12-31'"),/recipient_settings_start_date_check/);
  await apply('027_claim_based_countdown');
  assert.deepEqual(await snapshot(),before);
  assert.equal((await db.query('SELECT start_date FROM digixmas.recipient_settings')).rows[0].start_date,null);
  // The newer policy is stored only when a new calendar is packed.
  await db.query("INSERT INTO digixmas.gifts(gift_code,sender_email,completed_at,allow_early_start) VALUES ('abcdefghijk3','s@example.test','2026-12-31T01:00:00Z',true)");
  await db.query("INSERT INTO digixmas.recipient_settings(gift_code,start_date,timezone) VALUES ('abcdefghijk3','2026-12-31','Asia/Taipei')");
  assert.equal((await db.query("SELECT (start_date+6)::text AS finish FROM digixmas.recipient_settings WHERE gift_code='abcdefghijk3'")).rows[0].finish,'2027-01-06');
  assert.deepEqual(await snapshot(),before);
});
