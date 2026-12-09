import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('progress timestamp migration keeps existing dates without inventing times',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const file of ['001_init.sql','003_fix_gift_code_check.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${file}`,import.meta.url),'utf8'));
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email) VALUES ('abcdefghijk2','sender@example.test')");
  await db.query("INSERT INTO digixmas.gift_days (gift_code,day,type,hung_date) VALUES ('abcdefghijk2',1,'letter','2026-12-19')");
  await db.query("INSERT INTO digixmas.opens (gift_code,day,opened_date) VALUES ('abcdefghijk2',1,'2026-12-19')");
  await db.exec(readFileSync(new URL('../db/migrations/015_progress_timestamps.sql',import.meta.url),'utf8'));
  const day=(await db.query("SELECT hung_date,hung_at FROM digixmas.gift_days WHERE gift_code='abcdefghijk2'" )).rows[0];
  const opened=(await db.query("SELECT opened_date,opened_at FROM digixmas.opens WHERE gift_code='abcdefghijk2'" )).rows[0];
  assert.equal(new Date(day.hung_date).toISOString().slice(0,10),'2026-12-19');assert.equal(day.hung_at,null);
  assert.equal(new Date(opened.opened_date).toISOString().slice(0,10),'2026-12-19');assert.equal(opened.opened_at,null);
});
