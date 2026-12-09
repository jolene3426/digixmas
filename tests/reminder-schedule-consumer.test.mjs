import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeReminderSchedule } from '../src/lib/reminder-schedule-consumer.ts';

test('only a completed scan acknowledges delivery; incomplete and busy must retry', async () => {
  const events = [];
  for (const status of ['busy', 'continuation-required']) {
    await assert.rejects(consumeReminderSchedule(async () => ({status}), event => events.push(event)), /reminder-scan-incomplete/);
  }
  assert.deepEqual(events, []);
  await consumeReminderSchedule(async () => ({status: 'complete', unknown: 0}), event => events.push(event));
  assert.deepEqual(events, ['reminder-scan-complete']);
});

test('failure and uncertain provider outcome emit safe, actionable events', async () => {
  const events = [];
  await assert.rejects(consumeReminderSchedule(async () => { throw new Error('private@example.test'); }, event => events.push(event)), /reminder-scan-failed/);
  await consumeReminderSchedule(async () => ({status: 'complete', unknown: 1}), event => events.push(event));
  assert.deepEqual(events, ['reminder-scan-failed', 'reminder-send-unknown', 'reminder-scan-complete']);
  assert.equal(JSON.stringify(events).includes('private@example.test'), false);
});
