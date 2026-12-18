import test from 'node:test';
import assert from 'node:assert/strict';
import { freshPromoDb } from './fixtures/promo-db.mjs';
import { createBindingStore, resolveLoginWithStore } from '../src/lib/access.ts';
import { finalizeWithQuota, registerSubmission } from '../src/lib/submission-store.ts';
import { readSenderPreview } from '../src/lib/sender-preview.ts';
import { saveSettingsWithQuery, settingsTimeZone } from '../src/lib/recipient-settings.ts';
import { isDayOpen } from '../src/lib/progress.ts';
import { recipientDays } from '../src/lib/recipient-view.ts';
import { queueDueReminders } from '../src/lib/reminder-queue.ts';
import { dispatchReminder } from '../src/lib/reminder-dispatch.ts';
import { packingMode, giftDate } from '../src/lib/countdown.ts';
import { receiverTreeCopy, treeState } from '../src/app/gift/[token]/tree-state.ts';
import { authorizedMediaPaths } from '../src/lib/media-access.ts';
import { unclaimedInviteGreeting } from '../src/lib/invite-store.ts';

const zone = 'Asia/Taipei';
const sender = 'sender@example.test';
const recipient = 'friend@example.test';
const quota = { exempt: true, baseLimit: 1 };
const instant = day => new Date(day + 'T18:30:00+08:00');

test('packing boundaries follow sender civil dates, through New Year', () => {
  const boundary = new Date('2026-12-19T16:00:00Z');
  assert.equal(packingMode(boundary, zone), 'packed');
  assert.equal(packingMode(boundary, 'America/New_York'), 'choice');
  assert.equal(packingMode(instant('2026-12-25'), zone), 'packed');
  assert.equal(packingMode(new Date('2026-12-31T15:59:59Z'), zone), 'packed');
  assert.equal(packingMode(new Date('2026-12-31T16:00:00Z'), zone), 'closed');
  assert.equal(giftDate('2026-12-31', 7), '2027-01-06');
});

test('packing fixes the start once, even with stale clients, delayed claims, and retries', async t => {
  const { client, db } = await freshPromoDb(t);
  await client.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Sam')", [sender]);
  // The queue reads each statement's returned rows, just like the Neon driver.
  client.transaction = build => db.transaction(async tx => {
    const results = [];
    for (const {text, values} of build({query: (text, values) => ({text, values})})) {
      results.push((await tx.query(text, values)).rows);
    }
    return results;
  });
  t.mock.timers.enable({ apis: ['Date'], now: instant('2026-12-19') });
  const wrap = async (code, flexible = false) => {
    await registerSubmission(client, sender, code, quota);
    const payload = { idempotencyKey: code, timezone: zone, recipientName: 'Mia', allowEarlyStart: flexible,
      gifts: Array.from({length: 7}, (_, i) => ({ id: i+1, date: giftDate('2026-12-19', i+1), content: { kind: 'snow' } })) };
    return finalizeWithQuota(client, sender, payload, 'local-test', async () => quota);
  };
  const claim = (code, day, timezone = zone) => resolveLoginWithStore(code, recipient, null,
    createBindingStore(client.query, { now: instant(day), timezone }));
  const settings = async code => (await client.query('SELECT start_date::text AS day, timezone, email_consent FROM digixmas.recipient_settings WHERE gift_code=$1', [code]))[0];
  const preview = code => readSenderPreview(client, code, sender, async () => assert.fail());
  const fixed = 'abcdefghijk2', flexible = 'abcdefghijk3', packed = 'abcdefghijk4', last = 'abcdefghijk5';
  assert.equal((await wrap(fixed)).status, 201);
  assert.equal((await wrap(flexible, true)).status, 201);
  t.mock.timers.setTime(+new Date('2026-12-20T00:05:00+08:00'));
  const overseas = 'abcdefghijk7';
  assert.equal((await wrap(overseas)).status, 201);
  const la = 'America/Los_Angeles';
  const bound = await resolveLoginWithStore(overseas, recipient, null,
    createBindingStore(client.query, { now: new Date(), timezone: la }));
  assert.equal(bound.action, 'bound');
  const first = await settings(overseas);
  assert.deepEqual(first, {day:'2026-12-20', timezone:zone, email_consent:false});
  assert.equal(isDayOpen(1, new Date(), first.timezone, first.day), true);
  assert.equal(isDayOpen(2, new Date('2026-12-20T15:59:59Z'), first.timezone, first.day), false);
  assert.equal(isDayOpen(2, new Date('2026-12-20T16:00:00Z'), first.timezone, first.day), true);
  await saveSettingsWithQuery(client.query, overseas, {
    timezone: settingsTimeZone(bound.gift, la), language: 'en', emailConsent: false,
  });
  await claim(overseas, '2026-12-24', 'Pacific/Kiritimati');
  assert.deepEqual(await settings(overseas), first);
  assert.equal(settingsTimeZone({...bound.gift, completed_at:'2026-12-19T03:00:00Z'}, la), la);
  t.mock.timers.setTime(+instant('2026-12-20'));
  assert.equal((await wrap(packed)).status, 201);
  assert.deepEqual(await settings(packed), { day: '2026-12-20', timezone: zone, email_consent: false });
  assert.equal((await unclaimedInviteGreeting(client, packed)).startEarly, true);
  assert.equal((await unclaimedInviteGreeting(client, fixed)).startEarly, false);
  assert.equal((await preview(packed)).startEarly, true);
  assert.equal((await preview(fixed)).startEarly, false);
  assert.equal((await preview(flexible)).startEarly, true);
  assert.equal((await claim(fixed, '2026-12-22')).action, 'bound');
  assert.equal(await settings(fixed), undefined);
  await claim(flexible, '2026-12-22');
  assert.equal((await settings(flexible)).day, '2026-12-22');
  assert.equal((await claim(packed, '2026-12-22')).action, 'bound');
  assert.equal((await claim(packed, '2026-12-24')).action, 'enter');
  const saved = await settings(packed);
  assert.deepEqual(saved, { day: '2026-12-20', timezone: zone, email_consent: false });
  const days = Array.from({length:7}, (_, i) => ({day:i+1, type:'letter', text:'fixture'}));
  for (const [day, count] of [[20,1],[22,3],[25,6],[26,7],[29,7]]) {
    const slots = recipientDays(days, days, {opens:[]}, instant('2026-12-'+day), zone, false, saved.day);
    assert.equal(slots.filter(slot => slot.unlocked).length, count);
    assert.ok(slots.slice(count).every(slot => slot.text === null && slot.type === null));
    assert.equal(slots[6].date, '2026-12-26');
  }
  for (const day of [3,4]) {
    const id = `packed_media_000${day}`;
    await client.query("UPDATE digixmas.gift_days SET type='photo' WHERE gift_code=$1 AND day=$2", [packed, day]);
    await client.query('UPDATE digixmas.gift_content SET media_url=$3 WHERE gift_code=$1 AND day=$2', [packed, day, 'media:'+id]);
    await client.query("INSERT INTO digixmas.submission_media (gift_code,media_id,sender_email,kind,content_type,status,sha256) VALUES ($1,$2,$3,'photo','image/png','ready',$4)", [packed, id, sender, 'a'.repeat(64)]);
  }
  assert.deepEqual([...(await authorizedMediaPaths(client, packed, [3,4], recipient, instant('2026-12-22'))).keys()], [3]);
  assert.equal((await authorizedMediaPaths(client, packed, [3], sender, instant('2026-12-22'))).size, 0);
  assert.deepEqual([...(await authorizedMediaPaths(client, packed, [3,4], recipient, new Date('2026-12-22T16:00:00Z'))).keys()], [3,4]);
  assert.equal(await queueDueReminders(client, packed, instant('2026-12-25')), 0);
  await client.query('UPDATE digixmas.recipient_settings SET email_consent=true, consent_at=now() WHERE gift_code=$1', [packed]);
  await queueDueReminders(client, packed, instant('2026-12-25'));
  assert.equal((await client.query("SELECT * FROM digixmas.reminder_outbox WHERE kind='final'")).length, 0);
  const final = instant('2026-12-26');
  assert.equal(await queueDueReminders(client, packed, final), 1);
  let sent = 0;
  assert.equal(await dispatchReminder(client, packed, 'final', 7, final, async mail => { assert.equal(mail.early, true); sent++; }), 'sent');
  assert.equal(sent, 1);
  t.mock.timers.setTime(+instant('2026-12-31'));
  assert.equal((await wrap(last)).status, 201);
  t.mock.timers.setTime(+instant('2027-01-01'));
  assert.equal((await wrap('abcdefghijk6')).error, 'season-closed');
  assert.equal((await wrap(last)).status, 201);
  await claim(last, '2027-01-03');
  assert.equal((await settings(last)).day, '2026-12-31');
  assert.equal(giftDate((await settings(last)).day, 7), '2027-01-06');
  const lastSettings = await settings(last);
  for (const [day, count] of [['2027-01-01',2], ['2027-01-05',6], ['2027-01-06',7]]) {
    const slots = recipientDays(days, days, {opens:[]}, instant(day), lastSettings.timezone, false, lastSettings.day);
    assert.equal(slots.filter(slot => slot.unlocked).length, count);
  }
  await saveSettingsWithQuery(client.query, last, {emailConsent:true, language:'en'});
  await queueDueReminders(client, last, instant('2027-01-05'));
  assert.equal((await client.query("SELECT * FROM digixmas.reminder_outbox WHERE gift_code=$1 AND kind='final'", [last])).length, 0);
  const januaryFinal = instant('2027-01-06');
  assert.equal(await queueDueReminders(client, last, januaryFinal), 1);
  let januarySent = 0;
  const mail = async message => { januarySent++; assert.equal(message.language, 'en'); assert.equal(message.early, true); assert.equal(message.day, 7); };
  assert.equal(await dispatchReminder(client, last, 'final', 7, januaryFinal, mail), 'sent');
  assert.equal(await dispatchReminder(client, last, 'final', 7, januaryFinal, mail), 'missing');
  assert.equal(await queueDueReminders(client, last, januaryFinal), 0);
  assert.equal(januarySent, 1);
  assert.equal((await preview(last)).startEarly, true);
});

test('tree copy uses countdown mode through and after Christmas', () => {
  const en = (_, text) => text;
  const copy = (done, flexible) => receiverTreeCopy('2026-12-25', false,
    {complete: done, more: false, remaining: done ? 0 : 1}, en, flexible ? '2026-12-26' : '2026-12-25', flexible);
  assert.equal(copy(false, true).subtitle, 'Come back tomorrow!');
  assert.equal(copy(true, true).title, 'Countdown complete!');
  assert.equal(copy(true, false).title, 'Merry Christmas!');
  const slots = Array.from({length:7}, (_, i) => ({ date:giftDate('2026-12-31', i+1), progress:{openedAt:'done', hangingAt:'done'} }));
  assert.equal(treeState('2027-01-05', slots).snow, false);
  assert.equal(treeState('2027-01-06', slots).snow, true);
  assert.equal(treeState('2027-01-06', slots.slice(0,6)).snow, false);
});
