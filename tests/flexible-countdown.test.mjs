import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { createBindingStore, resolveLoginWithStore } from '../src/lib/access.ts';
import { loadRoute } from './fixtures/route-stubs.mjs';
import { giftDate, giftNumber, countdownLabel } from '../src/lib/countdown.ts';
import { recipientDays } from '../src/lib/recipient-view.ts';
import { isDayOpen } from '../src/lib/progress.ts';
import { authorizedMediaPaths } from '../src/lib/media-access.ts';
import { validateFinalize } from '../src/lib/finalize-validation.ts';
import { appleReminderIcs } from '../src/lib/calendar-reminder.ts';
import { recipientReminder } from '../src/lib/reminder-rules.mjs';

const code = 'abcdefghijk2';
const start = '2026-12-13';
const zone = 'Asia/Taipei';
const now = new Date('2026-12-12T16:00:00Z');

test('seven consecutive civil dates with fixed defaults and no future contents', () => {
  assert.equal(giftDate('2026-11-29', 7), '2026-12-05');
  assert.equal(giftNumber(start, '2026-12-19'), 7);
  assert.equal(isDayOpen(1, now, zone), false);
  assert.equal(isDayOpen(1, now, 'America/New_York', start), false);
  assert.equal(isDayOpen(1, new Date(+now - 1), zone, start), false);
  for (let day = 1; day <= 7; day++) {
    const instant = new Date(+now + (day - 1) * 86400000);
    assert.equal(isDayOpen(day, instant, zone, start), true);
    assert.equal(isDayOpen(day + 1, instant, zone, start), false);
  }
  const days = [1,2].map(day => ({ day, type: 'letter' }));
  const result = recipientDays(days, days.map(({day}) => ({day,text:'hello'})), { opens: [] }, now, zone, false, start);
  assert.equal(result[0].text, 'hello');
  assert.equal(result[1].text, null);
  assert.equal(result[1].date, '2026-12-14');
});

test('only a boolean permission may be submitted, never a sender-selected early date', () => {
  const data = { idempotencyKey: code, timezone: zone, recipientName: 'Sam',
    gifts: Array.from({length:7}, (_, i) => ({ id: i+1, date: giftDate('2026-12-19', i+1), content: { kind: 'snow' } })) };
  assert.equal(validateFinalize(data).ok, true);
  assert.equal(validateFinalize({...data, allowEarlyStart:true}).value.allowEarlyStart, true);
  assert.equal(validateFinalize({...data, allowEarlyStart:'true'}).ok, false);
  assert.equal(validateFinalize({...data, startDate:start}).ok, false);
});

test('claim sets the flexible start once, preserves stored schedules and leaves fixed calendars alone', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE SCHEMA digixmas;
    CREATE TABLE digixmas.gifts(gift_code text PRIMARY KEY, sender_email text, recipient_email text, completed_at timestamptz, bound_date date, recipient_country text);
    CREATE TABLE digixmas.recipient_settings(gift_code text PRIMARY KEY, timezone text);
    CREATE TABLE digixmas.gift_content(gift_code text, day int, media_url text);
    CREATE TABLE digixmas.submission_media(gift_code text, media_id text, status text, sha256 text, retired_at timestamptz);`);
  for (const name of ['026_flexible_countdown','027_claim_based_countdown']) {
    await db.exec(readFileSync(new URL(`../db/migrations/${name}.sql`, import.meta.url),'utf8'));
  }
  const query = async (sql, params) => (await db.query(sql, params)).rows;
  const owner = 'recipient@example.test', sender = 'sender@example.test';
  const fixed='abcdefghijk3', existing='abcdefghijk4', late='abcdefghijk5', legacy='abcdefghijk6';
  for (const key of [code,fixed,existing,late,legacy]) {
    await query('INSERT INTO digixmas.gifts(gift_code,sender_email,recipient_email,completed_at,allow_early_start) VALUES ($1,$2,$3,now(),$4)',
      [key,sender,key===existing||key===legacy?owner:null,key!==fixed]);
  }
  await query("INSERT INTO digixmas.recipient_settings VALUES ($1,$2,'2026-12-19')",[existing,zone]);
  const resolve = (key,email,instant=now,timezone=zone) => resolveLoginWithStore(key,email,null,createBindingStore(query,{now:instant,timezone}));
  assert.equal((await resolve(code,sender)).action,'preview');
  assert.deepEqual((await Promise.all([resolve(code,owner),resolve(code,'another@example.test')])).map(r=>r.action),['bound','blocked']);
  assert.equal((await resolve(code,owner,new Date('2027-01-04'),'UTC')).action,'enter');
  assert.equal((await resolve(existing,owner)).action,'enter');
  assert.equal((await resolve(legacy,owner)).action,'enter');
  assert.equal((await resolve(fixed,owner)).action,'bound');
  assert.equal((await resolve(late,owner,new Date('2026-12-22T16:00:00Z'))).action,'bound');
  const schedules=await query('SELECT gift_code, timezone, start_date::text AS date FROM digixmas.recipient_settings ORDER BY gift_code');
  assert.deepEqual(schedules.map(r=>[r.gift_code,r.timezone,r.date]),[[code,zone,start],[existing,zone,'2026-12-19'],[late,zone,'2026-12-23']]);
  for(const day of [1,2]){
    const id='private_media_000'+day;
    await query('INSERT INTO digixmas.gift_content VALUES ($1,$2,$3)',[code,day,'media:'+id]);
    await query("INSERT INTO digixmas.submission_media VALUES ($1,$2,'ready','digest',null)",[code,id]);
  }
  assert.deepEqual([...(await authorizedMediaPaths({query},code,[1,2],owner,now)).keys()],[1]);
  const route=await loadRoute('gift/start');
  assert.equal((await route.POST()).status,410);
});

test('reminder and calendar dates follow the selected week', () => {
  const state = {now:new Date('2026-12-13T10:30:00Z'),consent:true,startSent:false,finalSent:false,catchupCount:0,openedDays:[]};
  assert.equal(recipientReminder({...state,index:1}),'start');
  assert.equal(recipientReminder({...state,index:7}),'final');
  assert.equal(recipientReminder({...state,index:8}),null);
  const ics = appleReminderIcs('abcd', now, null, start, 'en');
  assert.equal(ics.match(/BEGIN:VEVENT/g).length,7);
  for(let i=1;i<=7;i++) {
    assert.ok(ics.includes('DTSTART:202612'+(12+i)+'T183000'));
    assert.ok(ics.includes('SUMMARY:'+countdownLabel(i)));
  }
});
