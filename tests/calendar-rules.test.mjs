import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGiftAvailable } from '../src/lib/calendar-rules.mjs';

test('uses the server instant and the current IANA timezone at midnight', () => {
  const instant = new Date('2026-12-18T15:59:59Z');
  assert.equal(isGiftAvailable('2026-12-19', instant, 'Asia/Shanghai'), false);
  assert.equal(isGiftAvailable('2026-12-19', new Date('2026-12-18T16:00:00Z'), 'Asia/Shanghai'), true);
  assert.equal(isGiftAvailable('2026-12-19', instant, 'Pacific/Kiritimati'), true);
  assert.equal(isGiftAvailable('2026-12-19', instant, 'America/Los_Angeles'), false);
  assert.equal(isGiftAvailable('2026-12-25', new Date('2027-01-01T00:00:00Z'), 'UTC'), true);
});

test('rejects invalid dates, server time and timezone', () => {
  assert.throws(() => isGiftAvailable('2026-12-26', new Date(), 'UTC'), RangeError);
  assert.throws(() => isGiftAvailable('2026-12-19', new Date('invalid'), 'UTC'), RangeError);
  assert.throws(() => isGiftAvailable('2026-12-19', new Date(), ''), RangeError);
  assert.throws(() => isGiftAvailable('2026-12-19', new Date(), 'invalid/timezone'), RangeError);
});
