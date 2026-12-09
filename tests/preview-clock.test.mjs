import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { giftNow } from '../src/lib/preview-clock.ts';

test('preview clock applies only to the configured gift in preview', () => {
  const actual = new Date('2026-11-29T00:00:00Z');
  process.env.DIGIXMAS_PREVIEW_CLOCK_GIFT = 'synthetic-code';
  process.env.DIGIXMAS_PREVIEW_CLOCK_TIME = '2026-12-20T04:00:00Z';
  process.env.VERCEL_ENV = 'preview';
  assert.equal(giftNow('synthetic-code', actual).toISOString(), '2026-12-20T04:00:00.000Z');
  assert.equal(giftNow('another-code', actual), actual);
  process.env.VERCEL_ENV = 'production';
  assert.equal(giftNow('synthetic-code', actual), actual);
  process.env.VERCEL_ENV = 'preview';
  process.env.DIGIXMAS_PREVIEW_CLOCK_TIME = 'invalid';
  assert.equal(giftNow('synthetic-code', actual), actual);
});
