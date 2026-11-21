import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reminderStart, googleReminderUrl, appleReminderIcs, remainingReminderDays, dailyGoogleReminderUrl, dailyAppleReminderIcs } from '../src/lib/calendar-reminder.ts';

test('reminder corresponds to 18:30 in different timezones', () => {
  assert.equal(reminderStart('Asia/Shanghai').toISOString(), '2026-12-19T10:30:00.000Z');
  assert.equal(reminderStart('America/Los_Angeles').toISOString(), '2026-12-20T02:30:00.000Z');
  assert.equal(reminderStart('Pacific/Kiritimati').toISOString(), '2026-12-19T04:30:00.000Z');
  assert.throws(() => reminderStart('bad/zone'), RangeError);
});

test('remaining daily reminders start after first opening in the recipient timezone', () => {
  const instant = new Date('2026-12-20T02:30:00Z');
  assert.deepEqual(remainingReminderDays(instant, 'Asia/Taipei'), [21, 22, 23, 24, 25]);
  assert.deepEqual(remainingReminderDays(instant, 'America/Los_Angeles'), [20, 21, 22, 23, 24, 25]);
  assert.deepEqual(remainingReminderDays(new Date('2026-12-25T12:00:00Z'), 'Asia/Taipei'), []);
  assert.throws(() => remainingReminderDays(new Date('invalid'), 'Asia/Taipei'), RangeError);
});

test('calendar exports include event time but no gift or share token', () => {
  const url = new URL(googleReminderUrl('Asia/Shanghai'));
  assert.equal(url.searchParams.get('dates'), '20261219T103000Z/20261219T104500Z');
  assert.equal(url.searchParams.get('stz'), 'Asia/Shanghai');
  const ics = appleReminderIcs('1234-abcd', new Date('2026-11-20T00:00:00.375Z'));
  assert.match(ics, /DTSTAMP:20261120T000000Z\r\n/);
  assert.match(ics, /DTSTART:20261219T183000\r\n/);
  assert.match(ics, /TRIGGER:PT0M\r\n/);
  assert.throws(() => appleReminderIcs('bad\r\nATTENDEE:someone', new Date()), RangeError);
});

test('daily calendar invitations start the day after first opening at local 18:30', () => {
  const openedAt = new Date('2026-12-20T02:30:00Z');
  const google = new URL(dailyGoogleReminderUrl(openedAt, 'America/Los_Angeles'));
  assert.equal(google.searchParams.get('dates'), '20261221T023000Z/20261221T024500Z');
  assert.equal(google.searchParams.get('recur'), 'RRULE:FREQ=DAILY;COUNT=6');
  assert.equal(google.searchParams.get('stz'), 'America/Los_Angeles');
  const ics = dailyAppleReminderIcs('1234-abcd', openedAt, 'Asia/Taipei', new Date('2026-12-20T03:00:00Z'));
  assert.match(ics, /UID:1234-abcd-daily@digixmas\r\n/);
  assert.match(ics, /DTSTART:20261221T183000\r\n/);
  assert.match(ics, /RRULE:FREQ=DAILY;UNTIL=20261225T184500\r\n/);
  assert.equal(dailyGoogleReminderUrl(new Date('2026-12-25T12:00:00Z'), 'Asia/Taipei'), null);
  assert.equal(dailyAppleReminderIcs('1234-abcd', new Date('2026-12-25T12:00:00Z'), 'Asia/Taipei', new Date()), null);
});
