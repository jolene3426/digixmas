import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {resolveInvite} from '../src/lib/invite-store.ts';

test('legacy alias and current share code resolve only to completed calendars without binding',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const f of ['001_init.sql','003_fix_gift_code_check.sql','016_legacy_share_aliases.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${f}`,import.meta.url),'utf8'));
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  const code='abcdefghijk2',token='A'.repeat(43),secret='fake-legacy-secret',sender='sender@example.test',receiver='receiver@example.test';
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,completed_at) VALUES ($1,$2,now())',[code,sender]);
  const digest=createHmac('sha256',secret).update(`share:${token}`).digest('base64url');
  await db.query('INSERT INTO digixmas.legacy_share_aliases (legacy_calendar_id,share_digest,gift_code) VALUES ($1,$2,$3)',['legacy-id',digest,code]);
  assert.deepEqual(await resolveInvite(client,code,receiver,'Asia/Taipei',undefined),{status:200,calendarId:code,timezone:'Asia/Taipei',action:'claim'});
  assert.deepEqual(await resolveInvite(client,token,receiver,'Asia/Taipei',secret),{status:200,calendarId:code,timezone:'Asia/Taipei',action:'claim'});
  assert.equal((await resolveInvite(client,token,sender,'Asia/Taipei',secret)).action,'preview');
  assert.equal((await db.query('SELECT recipient_email FROM digixmas.gifts WHERE gift_code=$1',[code])).rows[0].recipient_email,null);
  assert.equal((await resolveInvite(client,token,receiver,'UTC','wrong-secret')).status,404);
  assert.equal((await resolveInvite(client,token,receiver,'UTC',undefined)).status,404);
  await db.query('UPDATE digixmas.gifts SET recipient_email=$1 WHERE gift_code=$2',[receiver,code]);
  assert.equal((await resolveInvite(client,token,receiver,'Asia/Taipei',secret)).action,'enter');
  assert.equal((await resolveInvite(client,token,'intruder@example.test','UTC',secret)).status,409);
  assert.equal((await resolveInvite(client,token,sender,'invalid-zone',secret)).timezone,'');
  await db.query('UPDATE digixmas.gifts SET completed_at=NULL WHERE gift_code=$1',[code]);
  assert.equal((await resolveInvite(client,token,receiver,'UTC',secret)).status,404);
});
