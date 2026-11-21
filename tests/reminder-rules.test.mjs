import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipientReminder, senderReminderDue } from '../src/lib/reminder-rules.mjs';

const state = { timeZone: 'Asia/Shanghai', consent: true, openedDays: [], startSent: false, finalSent: false, catchupCount: 0, catchupMinute: null };
const at = time => new Date(`2026-12-${time}+08:00`);

test('start reminder needs consent, unopened day 19 and local 18:30', () => {
  assert.equal(recipientReminder({...state, now: at('19T18:29:00')}), null);
  assert.equal(recipientReminder({...state, now: at('19T18:30:00')}), 'start');
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), openedDays: [19]}), null);
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), consent: false}), null);
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), startSent: true}), null);
});

test('general reminders require a confirmed time and are limited to two', () => {
  const now = at('22T19:00:00');
  assert.equal(recipientReminder({...state, now}), null);
  assert.equal(recipientReminder({...state, now, catchupMinute: 1110}), 'catchup');
  assert.equal(recipientReminder({...state, now, catchupMinute: 1110, catchupCount: 2}), null);
  assert.equal(recipientReminder({...state, now, catchupMinute: 1110, openedDays: [21]}), null);
});

test('final reminder has the reserved slot and prevents duplicate same-day reminders', () => {
  assert.equal(recipientReminder({...state, now: at('25T18:29:00'), catchupMinute: 600}), null);
  assert.equal(recipientReminder({...state, now: at('25T18:30:00'), catchupMinute: 600, catchupCount: 2}), 'final');
  assert.equal(recipientReminder({...state, now: at('25T19:00:00'), catchupMinute: 600, finalSent: true}), null);
  assert.equal(recipientReminder({...state, now: at('25T19:00:00'), catchupMinute: 600, openedDays: [25]}), 'catchup');
});

test('sender reminder uses sender local time and requires an unbound calendar', () => {
  const common = {timeZone: 'Asia/Shanghai', bound: false, sent: false};
  assert.equal(senderReminderDue({...common, now: at('21T18:29:00')}), false);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00')}), true);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00'), bound: true}), false);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00'), sent: true}), false);
});


test('rejects missing timezone and malformed progress', () => {
  assert.throws(() => recipientReminder({...state, now: at('19T18:30:00'), timeZone: undefined}), RangeError);
  assert.throws(() => recipientReminder({...state, now: at('19T18:30:00'), openedDays: ['19']}), TypeError);
});


test('start reminder follows the recipient timezone, not the server date', () => {
  const now = new Date('2026-12-20T02:30:00Z');
  assert.equal(recipientReminder({...state, now, timeZone: 'America/Los_Angeles'}), 'start');
  assert.equal(recipientReminder({...state, now, timeZone: 'Asia/Shanghai'}), null);
});
