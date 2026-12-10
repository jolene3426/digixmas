import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMediaCache } from '../src/lib/client-media-cache.ts';
import { GET } from '../src/app/api/locale/route.ts';

test('country default is Taiwan Chinese, other and missing English', async () => {
  for (const [country, expected] of [['TW', 'zh'], ['US', 'en'], [null, 'en']]) {
    const headers = country ? { 'x-vercel-ip-country': country } : {};
    const response = GET(new Request('https://example.test/api/locale', { headers }));
    assert.equal((await response.json()).language, expected);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('media cache batches, deduplicates and obeys expiry', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0, expiry = Date.now() + 60000;
  globalThis.fetch = async (_url, options) => {
    calls++;
    const { days } = JSON.parse(options.body);
    return Response.json({ items: days.map(day => ({ day, url: `https://example.test/${day}`, expiresAt: new Date(expiry).toISOString() })) });
  };
  try {
    const cache = createMediaCache();
    const [first, second] = await Promise.all([cache.getMany('gift', [1, 2]), cache.getMany('gift', [2])]);
    assert.equal(first[1], 'https://example.test/1');
    assert.equal(second[2], 'https://example.test/2');
    assert.equal(calls, 1);
    await cache.getMany('gift', [1]);
    assert.equal(calls, 1);
    expiry = Date.now() + 1000;
    await cache.getMany('other', [1]);
    await cache.getMany('other', [1]);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = originalFetch; }
});
