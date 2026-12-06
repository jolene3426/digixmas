import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reminderStart, googleReminderUrl, appleReminderIcs, dailyGoogleReminderUrl, dailyAppleReminderIcs } from '../src/lib/calendar-reminder.ts';
import { giftUrl } from '../src/lib/gift-url.ts';

test('reminder corresponds to 18:30 in different timezones', () => {
  assert.equal(reminderStart('Asia/Shanghai').toISOString(), '2026-12-19T10:30:00.000Z');
  assert.equal(reminderStart('America/Los_Angeles').toISOString(), '2026-12-20T02:30:00.000Z');
  assert.equal(reminderStart('Pacific/Kiritimati').toISOString(), '2026-12-19T04:30:00.000Z');
  assert.throws(() => reminderStart('bad/zone'), RangeError);
});

test('four calendar exports use the server-configured gift URL or no URL', () => {
  const code='abcdefghijk2', link=giftUrl(code,'https://example.test','production');
  assert.equal(link,'https://example.test/gift/abcdefghijk2');
  assert.equal(giftUrl(code,undefined,'production'),null);
  assert.equal(giftUrl(code,'https://example.test/path','production'),null);
  assert.equal(giftUrl('../invalid','https://example.test','production'),null);
  const now=new Date('2026-11-20T00:00:00Z'), opened=new Date('2026-12-19T00:00:00Z');
  for(const url of [googleReminderUrl('Asia/Taipei',link),dailyGoogleReminderUrl(opened,'Asia/Taipei',link)]) {
    assert.equal(new URL(url).searchParams.get('details').includes(link),true);
  }
  for(const ics of [appleReminderIcs('1234-abcd',now,link),dailyAppleReminderIcs('1234-abcd',opened,'Asia/Taipei',now,link)]) {
    assert.match(ics,/URL:https:\/\/example\.test\/gift\/abcdefghijk2\r\n/);
    assert.match(ics,/DESCRIPTION:.*\\nhttps:\/\/example\.test\/gift\/abcdefghijk2\r\n/);
  }
  for(const ics of [appleReminderIcs('1234-abcd',now,null),dailyAppleReminderIcs('1234-abcd',opened,'Asia/Taipei',now,null)]) assert.doesNotMatch(ics,/\r\nURL:/);
  assert.doesNotMatch(new URL(googleReminderUrl('Asia/Taipei',null)).searchParams.get('details'),/https?:\/\//);
  assert.doesNotMatch(new URL(dailyGoogleReminderUrl(opened,'Asia/Taipei',null)).searchParams.get('details'),/https?:\/\//);
  assert.match(appleReminderIcs('1234-abcd',now,'https://example.test/a,b;c'),/DESCRIPTION:.*a\\,b\\;c\r\n/);
  assert.match(appleReminderIcs('1234-abcd',now,link),/SUMMARY:到 Digi Xmas領取今天的聖誕驚喜\r\n/);
  assert.match(dailyAppleReminderIcs('1234-abcd',opened,'Asia/Taipei',now,link),/ACTION:DISPLAY\r\nDESCRIPTION:到 Digi Xmas領取今天的聖誕驚喜\r\n/);
});

test('calendar exports include event time but no gift or share token', () => {
  const url = new URL(googleReminderUrl('Asia/Shanghai'));
  assert.equal(url.searchParams.get('dates'), '20261219T103000Z/20261219T104500Z');
  assert.equal(url.searchParams.get('stz'), 'Asia/Shanghai');
  const ics = appleReminderIcs('1234-abcd', new Date('2026-11-20T00:00:00Z'));
  assert.match(ics, /DTSTART:20261219T183000\r\n/);
  assert.match(ics, /TRIGGER:PT0M\r\n/);
  assert.throws(() => appleReminderIcs('bad\r\nATTENDEE:someone', new Date()), RangeError);
});
