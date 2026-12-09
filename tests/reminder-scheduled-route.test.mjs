import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../src/app/api/cron/reminders/scheduled/route.ts';

test('scheduled route requires its own key and fails closed when database is unavailable', async t => {
  const previous = { secret: process.env.REMINDER_SCHEDULE_SECRET, cron: process.env.CRON_SECRET, db: process.env.DATABASE_URL };
  t.after(() => {
    for (const [key, value] of Object.entries({ REMINDER_SCHEDULE_SECRET: previous.secret, CRON_SECRET: previous.cron, DATABASE_URL: previous.db })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  process.env.REMINDER_SCHEDULE_SECRET = 'local-schedule-only';
  process.env.CRON_SECRET = 'local-other-maintenance';
  delete process.env.DATABASE_URL;
  const req = value => new Request('https://example.test/api/cron/reminders/scheduled', { headers: value ? { authorization: `Bearer ${value}` } : {} });
  assert.equal((await GET(req(null))).status, 401);
  assert.equal((await GET(req('local-other-maintenance'))).status, 401);
  assert.equal((await GET(req('local-schedule-only'))).status, 503);
});
