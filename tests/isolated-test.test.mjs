import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolatedCalendarTest } from '../src/lib/isolated-test.ts';

const keys = ['CALENDAR_TEST_AUTH', 'CALENDAR_DB_PATH', 'CALENDAR_MEDIA_DIR', 'DATABASE_URL', 'VERCEL'];
test('test identities and clock require local temporary storage and no cloud connection', (t) => {
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => keys.forEach(key => original[key] === undefined ? delete process.env[key] : process.env[key] = original[key]));
  process.env.CALENDAR_TEST_AUTH = '1';
  process.env.CALENDAR_DB_PATH = join(tmpdir(), 'sample-test.sqlite');
  process.env.CALENDAR_MEDIA_DIR = join(tmpdir(), 'sample-media');
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL;
  assert.equal(isolatedCalendarTest(), true);
  process.env.VERCEL = '1';
  assert.equal(isolatedCalendarTest(), false);
  delete process.env.VERCEL;
  process.env.DATABASE_URL = 'configured';
  assert.equal(isolatedCalendarTest(), false);
  delete process.env.DATABASE_URL;
  process.env.CALENDAR_DB_PATH = '/outside-temp/calendar.sqlite';
  assert.equal(isolatedCalendarTest(), false);
  process.env.CALENDAR_DB_PATH = join(tmpdir(), 'sample-test.sqlite');
  process.env.CALENDAR_MEDIA_DIR = '/outside-temp/media';
  assert.equal(isolatedCalendarTest(), false);
});
