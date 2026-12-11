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
    assert.equal(first.media[1], 'https://example.test/1');
    assert.equal(second.media[2], 'https://example.test/2');
    assert.equal(calls, 1);
    await cache.getMany('gift', [1]);
    assert.equal(calls, 1);
    expiry = Date.now() + 1000;
    await cache.getMany('other', [1]);
    await cache.getMany('other', [1]);
    assert.equal(calls, 3);
  } finally { globalThis.fetch = originalFetch; }
});


test('media cache keeps successful photos when another day fails and retries only the failure', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  let failDay2 = true;
  globalThis.fetch = async (_url, options) => {
    const { days } = JSON.parse(options.body);
    requests.push(days);
    const items = days
      .filter(day => day !== 2 || !failDay2)
      .map(day => ({ day, url: `https://example.test/${day}`, expiresAt: new Date(Date.now() + 60000).toISOString() }));
    const failures = failDay2 && days.includes(2) ? [{ day: 2, error: 'not-found' }] : [];
    return Response.json({ items, failures });
  };
  try {
    const cache = createMediaCache();
    const partial = await cache.getMany('gift', [1, 2]);
    assert.equal(partial.media[1], 'https://example.test/1');
    assert.equal(partial.media[2], undefined);
    assert.equal(partial.failures[2], 'not-found');

    failDay2 = false;
    const retried = await cache.getMany('gift', [1, 2]);
    assert.equal(retried.media[1], 'https://example.test/1');
    assert.equal(retried.media[2], 'https://example.test/2');
    assert.deepEqual(retried.failures, {});
    assert.deepEqual(requests, [[1, 2], [2]], 'cached success is retained and only the failed day is retried');
  } finally { globalThis.fetch = originalFetch; }
});
