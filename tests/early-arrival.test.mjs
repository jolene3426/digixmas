import assert from 'node:assert/strict';
import test from 'node:test';
import { daysUntilFirstGift } from '../src/lib/early-arrival.ts';
test('early arrival counts recipient calendar days and ends on local Dec 19', () => {
  assert.equal(daysUntilFirstGift('Asia/Taipei', new Date('2026-12-15T12:00:00Z')),4);
  assert.equal(daysUntilFirstGift('Asia/Taipei', new Date('2026-12-18T15:59:59Z')),1);
  const midnight = new Date('2026-12-18T16:00:00Z');
  assert.equal(daysUntilFirstGift('Asia/Taipei',midnight),0);
  assert.equal(daysUntilFirstGift('America/Los_Angeles',midnight),1);
});
