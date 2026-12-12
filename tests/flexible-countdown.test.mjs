import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { loadRoute, post, stubServer } from './fixtures/route-stubs.mjs';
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

test('only bound recipient can choose once before Dec 19. Media follows the saved date', async t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const db = new PGlite();
  t.after(() => db.close());
  // Standalone test tables, never run the pending migration.
  await db.exec(`CREATE SCHEMA digixmas;
    CREATE TABLE digixmas.gifts(gift_code text PRIMARY KEY, recipient_email text, completed_at timestamptz, allow_early_start boolean);
    CREATE TABLE digixmas.recipient_settings(gift_code text PRIMARY KEY, timezone text, start_date date);
    CREATE TABLE digixmas.gift_content(gift_code text, day int, media_url text);
    CREATE TABLE digixmas.submission_media(gift_code text, media_id text, status text, sha256 text, retired_at timestamptz);`);
  const client = { query: async (sql, params) => (await db.query(sql, params)).rows };
  const owner = 'recipient@example.test';
  for (const key of [code,'abcdefghijk3','abcdefghijk4','abcdefghijk5']) {
    await client.query('INSERT INTO digixmas.gifts VALUES ($1,$2,now(),$3)',[key,owner,key!=='abcdefghijk3']);
    await client.query('INSERT INTO digixmas.recipient_settings VALUES ($1,$2,NULL)',[key,zone]);
  }
  const login = email => stubServer(t,{email,client});
  login(null);
  const route = await loadRoute('gift/start');
  const choose = async (choice, giftCode=code) => (await route.POST(post({giftCode, choice}))).status;
  assert.equal(await choose('now'),404);
  login('other@example.test');
  assert.equal(await choose('now'),404);
  login(owner);
  assert.equal(await choose('now','abcdefghijk3'),404);
  assert.equal(await choose(start),400);
  assert.equal(await choose('christmas','abcdefghijk4'),200);
  assert.deepEqual(await Promise.all([choose('now'),choose('now')]).then(r=>r.sort()),[200,404]);
  assert.equal(await choose('christmas'),404);
  const saved = await client.query('SELECT start_date::text AS date FROM digixmas.recipient_settings ORDER BY gift_code');
  assert.deepEqual(saved.map(r=>r.date),[start,null,'2026-12-19',null]);
  for (const day of [1,2]) {
    const id = 'private_media_000' + day;
    await client.query('INSERT INTO digixmas.gift_content VALUES ($1,$2,$3)',[code,day,'media:'+id]);
    await client.query("INSERT INTO digixmas.submission_media VALUES ($1,$2,'ready','digest',null)",[code,id]);
  }
  assert.deepEqual([...(await authorizedMediaPaths(client,code,[1,2],owner,now)).keys()],[1]);
  assert.equal((await authorizedMediaPaths(client,code,[1,2],'other@example.test',now)).size,0);
  t.mock.timers.setTime(Date.parse('2026-12-18T16:00:00Z'));
  assert.equal(await choose('now','abcdefghijk5'),404);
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
