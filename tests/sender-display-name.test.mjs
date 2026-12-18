import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { freshPromoDb } from './fixtures/promo-db.mjs';
import { stubServer, loadRoute, post } from './fixtures/route-stubs.mjs';
import { displayName } from '../src/lib/display-name.ts';
import { ensureProfile, getProfile, saveProfile, dashboard } from '../src/lib/account-store.ts';
import { unclaimedInviteGreeting } from '../src/lib/invite-store.ts';
import { registerSubmission, finalizeSubmission } from '../src/lib/submission-store.ts';
import { submissionErrorKind } from '../src/app/studio/unified-submission.ts';

const sender = 'sender@example.test';
const recipient = 'recipient@example.test';
const code = 'abcdefghijk2';
const body = {
  idempotencyKey: code, recipientName: 'Mia', timezone: 'Asia/Taipei',
  gifts: Array.from({ length: 7 }, (_, i) => ({ id: i + 1, date: `2026-12-${19 + i}`, content: { kind: 'snow' } })),
};

test('public names trim whitespace, reject email and respect the 80-character limit', () => {
  assert.equal(displayName('  小明  '), '小明');
  assert.equal(displayName(' sender@example.test ', 'Sam'), 'Sam');
  assert.equal(displayName('', null, 'a'.repeat(81)), null);
  assert.equal(displayName('🎄'.repeat(80)), '🎄'.repeat(80));
  assert.equal(submissionErrorKind(422, 'sender-name-required'), 'name');
});

test('Google name fills a missing or email-valued profile and keeps a chosen name', async t => {
  const { client } = await freshPromoDb(t);
  assert.equal(await ensureProfile(client, sender, '  Google Sam  '), 'Google Sam');
  assert.equal(await getProfile(client, sender), 'Google Sam');
  await saveProfile(client, sender, 'Chosen Sam');
  assert.equal(await ensureProfile(client, sender, 'Google changed'), 'Chosen Sam');
  await saveProfile(client, sender, sender);
  assert.equal(await getProfile(client, sender), null);
  assert.equal(await ensureProfile(client, sender, 'Google Sam'), 'Google Sam');
  assert.equal(await ensureProfile(client, recipient, recipient), null);
});

test('profile API saves the signed-in Google name and validates chosen names', async t => {
  const { client } = await freshPromoDb(t);
  stubServer(t, { email: sender, name: 'Google Sam', client });
  const route = await loadRoute('profile');
  assert.deepEqual(await (await route.GET()).json(), { name: 'Google Sam' });
  assert.equal((await route.POST(post({ name: sender }))).status, 400);
  assert.deepEqual(await (await route.POST(post({ name: '  Chosen Sam  ' }))).json(), { name: 'Chosen Sam' });
  assert.deepEqual(await (await route.GET()).json(), { name: 'Chosen Sam' });
});

test('finalize rejects nameless sends, snapshots the account name and preserves successful retries', async t => {
  const { client } = await freshPromoDb(t);
  await registerSubmission(client, sender, code);
  assert.deepEqual(await finalizeSubmission(client, sender, body, 'fake-secret'), { status: 422, error: 'sender-name-required' });
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts'))[0].n, 0);
  await saveProfile(client, sender, sender);
  assert.equal((await finalizeSubmission(client, sender, body, 'fake-secret')).error, 'sender-name-required');
  await saveProfile(client, sender, 'Chosen Sam');
  assert.equal((await finalizeSubmission(client, sender, body, 'fake-secret')).status, 201);
  await saveProfile(client, sender, 'Changed later');
  assert.equal((await client.query('SELECT sender_name FROM digixmas.gifts WHERE gift_code=$1', [code]))[0].sender_name, 'Chosen Sam');
  await client.query('DELETE FROM digixmas.account_profiles WHERE email=$1', [sender]);
  assert.equal((await finalizeSubmission(client, sender, body, 'fake-secret')).status, 201);
});

test('finalize API uses the authenticated name even when the request supplies a sender name', async t => {
  const { client } = await freshPromoDb(t);
  stubServer(t, { email: sender, name: 'Google Sam', client, env: { AUTH_SECRET: 'fake-secret', APP_ORIGIN: 'https://example.test' } });
  await registerSubmission(client, sender, code);
  const route = await loadRoute('gift/finalize');
  const response = await route.POST(post({ ...body, senderName: 'Forged sender' }));
  assert.equal(response.status, 400);
  assert.equal((await route.POST(post(body))).status, 201);
  assert.equal((await client.query('SELECT sender_name FROM digixmas.gifts WHERE gift_code=$1', [code]))[0].sender_name, 'Google Sam');
});

test('legacy email-valued names resolve consistently in Workshop and current/legacy claim greetings', async t => {
  const { db, client } = await freshPromoDb(t);
  await saveProfile(client, sender, '小明 Sam');
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,sender_name,recipient_name,completed_at) VALUES ($1,$2,$2,\'Mia\',now())', [code, sender]);
  const legacyToken = 'A'.repeat(43), secret = 'fake-legacy-secret';
  const digest = createHmac('sha256', secret).update(`share:${legacyToken}`).digest('base64url');
  await db.query('INSERT INTO digixmas.legacy_share_aliases (legacy_calendar_id,share_digest,gift_code) VALUES ($1,$2,$3)', ['legacy-id', digest, code]);
  for (const storedName of [sender, '   ', null, 'Original Sam']) {
    await db.query('UPDATE digixmas.gifts SET sender_name=$1 WHERE gift_code=$2', [storedName, code]);
    const expected = storedName === 'Original Sam' ? storedName : '小明 Sam';
    for (const token of [code, legacyToken]) {
      assert.equal((await unclaimedInviteGreeting(client, token, secret)).sender, expected);
    }
    await db.query('UPDATE digixmas.gifts SET recipient_email=$1 WHERE gift_code=$2', [recipient, code]);
    const result = await dashboard(client, recipient, 'Asia/Taipei', new Date('2026-12-20T04:00:00Z'));
    assert.equal(result.received[0].senderName, expected);
    assert.doesNotMatch(JSON.stringify(result), /@example\.test/);
    await db.query('UPDATE digixmas.gifts SET recipient_email=NULL WHERE gift_code=$1', [code]);
  }
  await db.query('UPDATE digixmas.gifts SET recipient_email=$1 WHERE gift_code=$2', [recipient, code]);
  assert.equal(await unclaimedInviteGreeting(client, code), null);
});
