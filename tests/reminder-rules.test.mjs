import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipientReminder, senderReminderDue } from '../src/lib/reminder-rules.mjs';

const state = { timeZone: 'Asia/Shanghai', consent: true, openedDays: [], startSent: false, finalSent: false, catchupCount: 0, catchupMinute: null };
const at = time => new Date(`2026-12-${time}+08:00`);

test('start reminder needs consent, unopened day 19 and Taiwan 18:30', () => {
  assert.equal(recipientReminder({...state, now: at('19T18:29:00')}), null);
  assert.equal(recipientReminder({...state, now: at('19T18:30:00')}), 'start');
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), openedDays: [19]}), null);
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), consent: false}), null);
  assert.equal(recipientReminder({...state, now: at('19T19:00:00'), startSent: true}), null);
});

test('general reminders are at Taiwan 18:30 and limited to two', () => {
  assert.equal(recipientReminder({...state, now: at('22T18:29:00')}), null);
  assert.equal(recipientReminder({...state, now: at('22T18:30:00')}), 'catchup');
  assert.equal(recipientReminder({...state, now: at('22T19:00:00'), catchupCount: 2}), null);
  assert.equal(recipientReminder({...state, now: at('22T19:00:00'), openedDays: [21]}), null);
});

test('final reminder has the reserved slot and prevents duplicate same-day reminders', () => {
  assert.equal(recipientReminder({...state, now: at('25T18:29:00'), catchupMinute: 600}), null);
  assert.equal(recipientReminder({...state, now: at('25T18:30:00'), catchupMinute: 600, catchupCount: 2}), 'final');
  assert.equal(recipientReminder({...state, now: at('25T19:00:00'), catchupMinute: 600, finalSent: true}), null);
  assert.equal(recipientReminder({...state, now: at('25T19:00:00'), catchupMinute: 600, openedDays: [25]}), 'catchup');
});

test('sender reminder uses Taiwan time and requires an unbound calendar', () => {
  const common = {timeZone: 'Asia/Shanghai', bound: false, sent: false};
  assert.equal(senderReminderDue({...common, now: at('21T18:29:00')}), false);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00')}), true);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00'), bound: true}), false);
  assert.equal(senderReminderDue({...common, now: at('21T18:30:00'), sent: true}), false);
});


test('rejects invalid time and malformed progress', () => {
  assert.throws(() => recipientReminder({...state, now: new Date(NaN)}), RangeError);
  assert.throws(() => recipientReminder({...state, now: at('19T18:30:00'), openedDays: ['19']}), TypeError);
});


test('start reminder follows Taiwan time for recipients in America', () => {
  const now = new Date('2026-12-19T10:30:00Z');
  assert.equal(recipientReminder({...state, now, timeZone: 'America/Los_Angeles'}), 'start');
  assert.equal(recipientReminder({...state, now: new Date('2026-12-19T10:29:00Z'), timeZone: 'America/Los_Angeles'}), null);
});
