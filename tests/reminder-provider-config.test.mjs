import test from 'node:test';
import assert from 'node:assert/strict';
import { configuredReminderProvider } from '../src/lib/reminder-provider-config.ts';
import { MailNotAcceptedError } from '../src/lib/resend-provider.ts';

const entry = {
  subject: 'Reminder',
  body: 'Hello {recipient}',
  openLabel: 'Open',
  unsubscribeLabel: 'Unsubscribe',
};
const copy = JSON.stringify({
  sender_done: entry,
  sender_unbound: entry,
  start: entry,
  catchup: entry,
  final: entry,
});
const baseEnv = {
  VERCEL_ENV: 'preview',
  REMINDER_EMAIL_ENABLED: 'true',
  REMINDER_TEST_RECIPIENTS: 'Allowed@Example.Test, second@example.test',
  RESEND_API_KEY: 'test-key',
  RESEND_FROM: 'sender@example.test',
  RESEND_REPLY_TO: 'reply@example.test',
  REMINDER_COPY_JSON: copy,
  AUTH_SECRET: 'test-secret',
  VERCEL_URL: 'preview.example.test',
};
const reminder = (to, kind = 'start') => ({
  code: 'abcdefghijk2',
  kind,
  day: 1,
  to,
  idempotencyKey: `test/${kind}`,
  consentAt: '2026-12-10T00:00:00.000Z',
  language: 'en',
  recipient: 'Recipient',
  sender: 'Sender',
});

function stubFetch(calls) {
  return async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ id: 'test-message' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

test('preview reminder provider requires an explicit non-empty allowlist and complete config', () => {
  assert.equal(configuredReminderProvider({ ...baseEnv, REMINDER_TEST_RECIPIENTS: undefined }), null);
  assert.equal(configuredReminderProvider({ ...baseEnv, REMINDER_TEST_RECIPIENTS: ' , ' }), null);
  assert.equal(configuredReminderProvider({ ...baseEnv, REMINDER_EMAIL_ENABLED: 'false' }), null);

  for (const key of [
    'RESEND_API_KEY',
    'RESEND_FROM',
    'RESEND_REPLY_TO',
    'REMINDER_COPY_JSON',
    'AUTH_SECRET',
    'VERCEL_URL',
  ]) {
    assert.equal(configuredReminderProvider({ ...baseEnv, [key]: '' }), null, key);
  }

  for (const environment of ['development', 'test', 'staging', undefined]) {
    assert.equal(configuredReminderProvider({ ...baseEnv, VERCEL_ENV: environment }), null, String(environment));
  }
});

test('preview provider rejects non-allowlisted recipients before calling Resend', async () => {
  const calls = [];
  const provider = configuredReminderProvider(baseEnv, { request: stubFetch(calls) });
  assert.equal(typeof provider, 'function');

  await assert.rejects(
    () => provider(reminder('other@example.test', 'sender_unbound')),
    error => error instanceof Error && !(error instanceof MailNotAcceptedError),
  );
  assert.equal(calls.length, 0);
});

test('preview provider sends to allowlisted recipients case-insensitively and uses the deployment origin', async () => {
  const calls = [];
  const provider = configuredReminderProvider(baseEnv, { request: stubFetch(calls) });

  await provider(reminder(' allowed@example.test ', 'sender_unbound'));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.to, [' allowed@example.test ']);
  assert.match(body.html, /https:\/\/preview\.example\.test\/gift\/abcdefghijk2\?from=email/);
  assert.match(body.text, /https:\/\/preview\.example\.test\/gift\/abcdefghijk2\?from=email/);
});

test('preview provider prefers the deployment VERCEL_URL over APP_ORIGIN', async () => {
  const calls = [];
  const provider = configuredReminderProvider(
    { ...baseEnv, APP_ORIGIN: 'https://app.example.test' },
    { request: stubFetch(calls) },
  );

  await provider(reminder('second@example.test', 'recipient_confirm'));

  const body = JSON.parse(calls[0].init.body);
  assert.match(body.html, /https:\/\/preview\.example\.test\/studio/);
  assert.doesNotMatch(body.html, /app\.example\.test/);
});

test('production provider behavior does not require or apply the preview allowlist', async () => {
  const calls = [];
  const provider = configuredReminderProvider(
    {
      ...baseEnv,
      VERCEL_ENV: 'production',
      REMINDER_TEST_RECIPIENTS: undefined,
      APP_ORIGIN: 'https://app.example.test',
      VERCEL_URL: 'deployment.example.test',
    },
    { request: stubFetch(calls) },
  );

  await provider(reminder('anyone@example.test'));

  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.to, ['anyone@example.test']);
  assert.match(body.html, /https:\/\/app\.example\.test\/gift\/abcdefghijk2\?from=email/);
});
