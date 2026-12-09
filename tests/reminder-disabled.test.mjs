import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../src/app/api/cron/reminders/route.ts';

test('legacy reminder endpoint cannot send even when its cron secret is valid', async () => {
  process.env.CRON_SECRET = 'local-test-only';
  const result = await GET(new Request('http://localhost/api/cron/reminders', { headers: { authorization: 'Bearer local-test-only' } }));
  assert.equal(result.status, 503);
  assert.deepEqual(await result.json(), { error: 'reminders-not-ready' });
  delete process.env.CRON_SECRET;
});
