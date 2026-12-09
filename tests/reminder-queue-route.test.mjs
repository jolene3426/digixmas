import test from 'node:test';
import assert from 'node:assert/strict';
import { POST } from '../src/app/api/queues/reminder-scan/route.ts';

test('queue endpoint is disabled before parsing requests by default', async () => {
  const prior = process.env.REMINDER_QUEUE_ENABLED;
  delete process.env.REMINDER_QUEUE_ENABLED;
  try {
    const response = await POST(new Request('http://localhost/api/queues/reminder-scan', { method: 'POST', body: 'invalid' }));
    assert.equal(response.status, 503);
  } finally {
    if (prior === undefined) delete process.env.REMINDER_QUEUE_ENABLED;
    else process.env.REMINDER_QUEUE_ENABLED = prior;
  }
});
