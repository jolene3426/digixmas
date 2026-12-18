import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRoute, post, stubServer } from './fixtures/route-stubs.mjs';
import { startPolarCheckout } from '../src/app/studio/unified-submission.ts';

test('checkout closes at the sender’s New Year midnight before contacting Polar or writing', async t => {
  let calls = 0, writes = 0;
  stubServer(t, {
    email: 'sender@example.test', client: { query: async () => { writes++; return []; } },
    env: { BILLING_ENABLED: 'true', POLAR_SANDBOX_ACCESS_TOKEN: 'fake-only', POLAR_SANDBOX_PRODUCT_ID: 'test-product' },
  });
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ id: 'fake-checkout', url: 'https://example.invalid/checkout', amount: 299, currency: 'USD' });
  });
  const { POST } = await loadRoute('payment/checkout');
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T15:59:59Z') });
  assert.equal((await POST(post({ timezone: 'Asia/Taipei', currency: 'usd' }))).status, 200);
  assert.equal(calls, 1); assert.equal(writes, 1);
  t.mock.timers.setTime(+new Date('2026-12-31T16:00:00Z'));
  for (const body of [{ timezone: 'Asia/Taipei' }, {}]) {
    const response = await POST(post(body));
    assert.equal(response.status, 410);
    assert.deepEqual(await response.json(), { error: 'season-closed' });
  }
  assert.equal(calls, 1); assert.equal(writes, 1);
  // It is still December 31 for this sender.
  assert.equal((await POST(post({ timezone: 'America/Los_Angeles' }))).status, 200);
  assert.equal(calls, 2); assert.equal(writes, 2);
  assert.equal((await POST(post({ timezone: 'invalid-zone' }))).status, 400);
  assert.equal(calls, 2); assert.equal(writes, 2);
});

test('checkout client sends its clock and displays the season-closed result', async t => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/payment/checkout');
    assert.deepEqual(JSON.parse(init.body), { currency: 'twd', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    return Response.json({ error: 'season-closed' }, { status: 410 });
  });
  assert.deepEqual(await startPolarCheckout('twd'), { ok: false, reason: 'season-closed' });
});
