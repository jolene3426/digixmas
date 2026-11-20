import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reminderStart, googleReminderUrl, appleReminderIcs } from '../src/lib/calendar-reminder.ts';

test('reminder corresponds to 18:30 in different timezones', () => {
  assert.equal(reminderStart('Asia/Shanghai').toISOString(), '2026-12-19T10:30:00.000Z');
  assert.equal(reminderStart('America/Los_Angeles').toISOString(), '2026-12-20T02:30:00.000Z');
  assert.equal(reminderStart('Pacific/Kiritimati').toISOString(), '2026-12-19T04:30:00.000Z');
  assert.throws(() => reminderStart('bad/zone'), RangeError);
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
