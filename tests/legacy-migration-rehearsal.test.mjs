import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {mapLegacyCalendar} from './support/legacy-rehearsal.mjs';
import {resolveInvite} from '../src/lib/invite-store.ts';

const calendar={id:'fake-uuid',sender_id:'sender@example.test',receiver_id:'recipient@example.test',bound_at:'2026-12-19T00:00:00Z',recipient_name:'Recipient',share_token_hash:'fake-digest',status:'shared',receiver_binding_active:true,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-02T00:00:00Z'};
const gifts=Array.from({length:7},(_,i)=>({gift_id:i+1,gift_date:`2026-12-${25-i}`,details:{kind:'letter',signature:'S'},note:`note-${i+1}`,title:`title-${i+1}`,label:`label-${i+1}`,theme:'red',image:'',audio:''}));
const progress=[{gift_id:7,opened_at:'2026-12-19T12:00:00Z',hanging_at:'2026-12-19T13:00:00Z'}];

test('local legacy rehearsal maps content and progress by original date, preserving binding and share digest',()=>{
  const mapped=mapLegacyCalendar(calendar,gifts,progress);
  assert.equal(mapped.shareDigest,calendar.share_token_hash);assert.equal(mapped.receiver,calendar.receiver_id);
  assert.equal(mapped.days[0].day,1);assert.equal(mapped.days[0].legacyId,7);assert.equal(mapped.days[0].text,'note-7');
  assert.equal(mapped.days[0].details.legacyTitle,'title-7');assert.equal(mapped.days[0].openedAt,progress[0].opened_at);
  assert.equal(mapped.days[0].hangingAt,progress[0].hanging_at);assert.equal(mapped.days[6].text,'note-1');
});

test('local legacy rehearsal refuses drafts, disabled bindings, incomplete dates, media and orphan progress',()=>{
  assert.throws(()=>mapLegacyCalendar({...calendar,status:'draft'},gifts,progress));
  assert.throws(()=>mapLegacyCalendar({...calendar,receiver_binding_active:false},gifts,progress));
  assert.throws(()=>mapLegacyCalendar(calendar,[...gifts.slice(0,6),{...gifts[6],gift_date:gifts[0].gift_date}],progress));
  assert.throws(()=>mapLegacyCalendar(calendar,[...gifts.slice(0,6),{...gifts[6],image:'fake-media'}],progress));
  assert.throws(()=>mapLegacyCalendar(calendar,gifts,[{gift_id:8,opened_at:'2026-12-19T12:00:00Z'}]));
});

test('synthetic legacy alias resolves to the mapped calendar and its bound account after date reorder',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const f of ['001_init.sql','003_fix_gift_code_check.sql','005_submission_state.sql','015_progress_timestamps.sql','016_legacy_share_aliases.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${f}`,import.meta.url),'utf8'));
  const token='A'.repeat(43),secret='fake-secret',digest=createHmac('sha256',secret).update(`share:${token}`).digest('base64url');
  const mapped=mapLegacyCalendar({...calendar,share_token_hash:digest},gifts,progress),code='abcdefghijk2';
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,bound_date,completed_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)',[code,mapped.sender,mapped.receiver,'2026-12-19','2026-12-02T00:00:00Z',mapped.createdAt]);
  await db.query('INSERT INTO digixmas.legacy_share_aliases (legacy_calendar_id,share_digest,gift_code) VALUES ($1,$2,$3)',[mapped.legacyId,mapped.shareDigest,code]);
  for(const d of mapped.days){
    await db.query('INSERT INTO digixmas.gift_days (gift_code,day,type,style,hung_date,hung_at) VALUES ($1,$2,$3,$4,$5,$6)',[code,d.day,d.type,d.style,d.hangingAt?'2026-12-19':null,d.hangingAt]);
    await db.query('INSERT INTO digixmas.gift_content (gift_code,day,text,details) VALUES ($1,$2,$3,$4::jsonb)',[code,d.day,d.text,JSON.stringify(d.details)]);
    await db.query('INSERT INTO digixmas.opens (gift_code,day,opened_date,opened_at) VALUES ($1,$2,$3,$4)',[code,d.day,d.openedAt?'2026-12-19':null,d.openedAt]);
  }
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  assert.equal((await resolveInvite(client,token,mapped.receiver,'Asia/Taipei',secret)).calendarId,code);
  assert.equal((await resolveInvite(client,token,'other@example.test','Asia/Taipei',secret)).status,409);
  const [row]=(await db.query('SELECT c.text,o.opened_at,d.hung_at FROM digixmas.gift_content c JOIN digixmas.opens o USING(gift_code,day) JOIN digixmas.gift_days d USING(gift_code,day) WHERE c.gift_code=$1 AND c.day=1',[code])).rows;
  assert.equal(row.text,'note-7');assert.equal(new Date(row.opened_at).toISOString(),'2026-12-19T12:00:00.000Z');assert.equal(new Date(row.hung_at).toISOString(),'2026-12-19T13:00:00.000Z');
});
