import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { makePromoToken, promoTokenHash, readQuota, redeemPromoCode, DEFAULT_CALENDAR_LIMIT, isQuotaExempt } from '../src/lib/promo-store.ts';
import { registerSubmission, finalizeSubmission } from '../src/lib/submission-store.ts';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(file => file.endsWith('.sql')).sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  await db.exec("INSERT INTO digixmas.account_profiles (email,name) VALUES ('alice@example.test','Alice'),('mallory@example.test','Mallory'),('jolene@example.test','Jolene')");
  return {
    db,
    client: {
      query: async (text, values = []) => (await db.query(text, values)).rows,
      // The store builds its statements synchronously, then awaits them.
      transaction: async build => db.transaction(tx => runStatements(build, tx, false)),
    },
  };
}

const NOW = new Date(Date.now() + 60 * 1000);
const EXPIRY = new Date(Date.now() + 30 * 24 * 3600 * 1000);
const LATER = new Date(Date.now() + 365 * 24 * 3600 * 1000);
const SECRET = 'test-secret-not-a-real-one';

/** Insert a batch straight into the table, mirroring what the CLI script does. */
async function issue(client, { batch = 'friends', count = 1, bonus = 2, expiresAt = EXPIRY, label = null } = {}) {
  const tokens = [];
  for (let index = 0; index < count; index += 1) {
    const bytes = randomBytes(32);
    const token = bytes.toString('base64url');
    await client.query('INSERT INTO digixmas.promo_codes (token_hash,batch,label,created_by,bonus_calendars,expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [createHash('sha256').update(bytes).digest('hex'), batch, label, 'jolene@example.test', bonus, expiresAt.toISOString()]);
    tokens.push(token);
  }
  return { tokens };
}

/** The store hands back either a list of promises or one promise of results. */
async function runStatements(build, tx, stringifyId) {
  const query = (text, values = []) => tx.query(text, values);
  const built = build({ query });
  const results = Array.isArray(built) ? await Promise.all(built) : await built;
  const rows = Array.isArray(results) ? results : [results];
  return rows.map(result => (result?.rows ?? []).map(row => (stringifyId && Object.hasOwn(row, 'id') && !Array.isArray(row)) ? { ...row, id: String(row.id) } : row));
}

const CODE = (n) => `abcdefghijk${n}`;
const giftBody = (code) => ({
  idempotencyKey: code,
  timezone: 'Asia/Taipei',
  recipientName: 'Friend',
  gifts: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, date: `2026-12-${19 + index}`, content: { kind: 'snow' } })),
});

/**
 * Register then finalize one calendar the way the real routes do: the caller
 * reads the account's total allowance (plan + bonus) and passes that in, so the
 * store never adds the bonus a second time.
 */
async function sendCalendar(client, email, code, { exempt = false } = {}) {
  const rule = { baseLimit: (await readQuota(client, email)).limit, exempt };
  await registerSubmission(client, email, code, rule);
  return finalizeSubmission(client, email, giftBody(code), SECRET, rule);
}

test('promo token format and hashing are plain sha256 over the raw 32 bytes', () => {
  const token = makePromoToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Set(Array.from({ length: 50 }, makePromoToken)).size, 50);
  assert.equal(promoTokenHash(token).length, 64);
  assert.match(promoTokenHash(token), /^[0-9a-f]{64}$/);
  // Plain sha256 of the decoded bytes: reproducible by any other script.
  assert.equal(promoTokenHash(token), createHash('sha256').update(Buffer.from(token, 'base64url')).digest('hex'));
  assert.equal(promoTokenHash(token), promoTokenHash(token));
  assert.notEqual(promoTokenHash(token), token);
  assert.equal(promoTokenHash(token.slice(1)), null);
  assert.equal(promoTokenHash(`${token}A`), null);
  assert.equal(promoTokenHash('*'.repeat(43)), null);
  assert.equal(promoTokenHash('A'.repeat(42) + '='), null);
  assert.equal(promoTokenHash(null), null);
  assert.equal(promoTokenHash(12345), null);
  assert.equal(promoTokenHash(undefined), null);
});

test('a valid token can be claimed exactly once, by exactly one account', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await issue(client, { count: 1 });
  assert.deepEqual(await redeemPromoCode(client, 'alice@example.test', tokens[0], NOW), { outcome: 'claimed', bonusCalendars: 2 });
  assert.equal((await redeemPromoCode(client, 'bob@example.test', tokens[0], NOW)).outcome, 'already-claimed');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', tokens[0], NOW)).outcome, 'already-claimed');
  const quota = await readQuota(client, 'alice@example.test');
  assert.equal(quota.bonus, 2);
  assert.equal(quota.limit, DEFAULT_CALENDAR_LIMIT + 2);
  assert.equal(quota.remaining, 3);
  assert.equal((await readQuota(client, 'bob@example.test')).bonus, 0);
});

test('claiming works when the database returns the promo id as a string (Neon)', async t => {
  const { db, client } = await freshDb(t);
  const { tokens } = await issue(client, { count: 1 });
  // Neon returns bigint columns as strings; PGlite returns numbers. Force the
  // string shape so a number-only check cannot slip past this test.
  const strict = {
    query: async (text, values = []) => {
      const rows = await client.query(text, values);
      return rows.map(row => (Object.hasOwn(row, 'id') && !Array.isArray(row)) ? { ...row, id: String(row.id) } : row);
    },
    transaction: async build => db.transaction(tx => runStatements(build, tx, true)),
  };
  assert.deepEqual(await redeemPromoCode(strict, 'alice@example.test', tokens[0], NOW), { outcome: 'claimed', bonusCalendars: 2 });
  assert.equal((await readQuota(strict, 'alice@example.test')).bonus, 2);
  assert.equal(String((await client.query('SELECT claimed_by_email FROM digixmas.promo_codes'))[0].claimed_by_email), 'alice@example.test');
});

test('three accounts racing one token: exactly one wins', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await issue(client, { count: 1 });
  const names = ['alice', 'bob', 'carol'];
  const results = await Promise.all(names.map(name => redeemPromoCode(client, `${name}@example.test`, tokens[0], NOW)));
  assert.equal(results.filter(result => result.outcome === 'claimed').length, 1);
  const winner = names[results.findIndex(result => result.outcome === 'claimed')];
  assert.equal((await readQuota(client, `${winner}@example.test`)).bonus, 2);
  for (const loser of names.filter(name => name !== winner)) {
    assert.equal((await readQuota(client, `${loser}@example.test`)).bonus, 0);
  }
});

test('expired and unknown tokens are refused without granting anything', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await issue(client, { count: 1, expiresAt: new Date(Date.now() + 24 * 3600 * 1000) });
  await client.query("UPDATE digixmas.promo_codes SET expires_at='2026-01-01T00:00:00Z' WHERE batch='friends'");
  assert.equal((await redeemPromoCode(client, 'alice@example.test', tokens[0], LATER)).outcome, 'expired');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', 'not-a-token', NOW)).outcome, 'invalid');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', makePromoToken(), NOW)).outcome, 'invalid');
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 0);
  assert.equal((await redeemPromoCode(client, 'bob@example.test', tokens[0], LATER)).outcome, 'expired');
  assert.equal((await client.query('SELECT claimed_by_email FROM digixmas.promo_codes'))[0].claimed_by_email, null);
});

test('the one-claim-per-account rule is enforced by the database too', async t => {
  const { db, client } = await freshDb(t);
  const first = await issue(client, { batch: 'a', count: 1 });
  const second = await issue(client, { batch: 'b', count: 1 });
  assert.equal((await redeemPromoCode(client, 'alice@example.test', first.tokens[0], NOW)).outcome, 'claimed');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', second.tokens[0], NOW)).outcome, 'already-claimed');
  // The second token was refunded to unclaimed by the rollback, not burnt.
  assert.equal((await client.query("SELECT claimed_by_email FROM digixmas.promo_codes WHERE batch='b'"))[0].claimed_by_email, null);
  await assert.rejects(
    () => db.query("UPDATE digixmas.promo_codes SET claimed_by_email='ALICE@example.test',claimed_at=now() WHERE batch='b'"),
    /promo_codes_one_claim_per_account|duplicate key/,
  );
});

test('a failed credit rolls back the claim, so the link is not burnt', async t => {
  const { db, client } = await freshDb(t);
  await issue(client, { batch: 'p1', count: 1 });
  // Force the credit insert to fail after the claim UPDATE has succeeded.
  await db.exec("ALTER TABLE digixmas.account_quotas ADD CONSTRAINT block_credit CHECK (source <> 'promo')");
  const [row] = await client.query('SELECT token_hash FROM digixmas.promo_codes');
  assert.ok(row.token_hash);
  const { tokens } = await issue(client, { batch: 'p2', count: 1 });
  // Claim, redemption log and credit now ship as one CTE, so a broken credit
  // must take the claim down with it: either it throws or it declines cleanly,
  // and in both cases the link stays unclaimed and no quota is granted.
  await assert.rejects(
    () => redeemPromoCode(client, 'alice@example.test', tokens[0], NOW),
    /./,
    'a credit that cannot be written must surface as an error, not a silent success',
  );
  const after = await client.query("SELECT claimed_by_email FROM digixmas.promo_codes WHERE batch='p2'");
  assert.equal(after[0].claimed_by_email, null, 'claim must be rolled back with the failed credit');
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 0);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.promo_redemptions'))[0].n, 0);
});

test('quotas add up from real sent calendars and never go negative', async t => {
  const { client } = await freshDb(t);
  const one = await issue(client, { batch: 'p1', count: 1 });
  await redeemPromoCode(client, 'alice@example.test', one.tokens[0], NOW);
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 2);
  const two = await issue(client, { batch: 'p2', count: 1, bonus: 5 });
  assert.equal((await redeemPromoCode(client, 'alice@example.test', two.tokens[0], NOW)).outcome, 'already-claimed');
  await client.query("INSERT INTO digixmas.account_quotas (email,source,bonus_calendars) VALUES ('alice@example.test','admin',5)");
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 7);

  // alice has 7 bonus credits, so two calendars go through within the limit of 8.
  assert.equal((await sendCalendar(client, 'alice@example.test', CODE(2))).status, 201);
  assert.equal((await sendCalendar(client, 'alice@example.test', CODE(3))).status, 201);
  const quota = await readQuota(client, 'alice@example.test');
  assert.equal(quota.used, 2);
  assert.equal(quota.limit, 8);
  assert.equal(quota.remaining, 6);

  await client.query("INSERT INTO digixmas.submissions (gift_code, sender_email, status) VALUES ($1,'alice@example.test','preparing')", [CODE(4)]);
  assert.equal((await readQuota(client, 'alice@example.test')).used, 2);
  assert.equal((await readQuota(client, 'nobody@example.test')).remaining, DEFAULT_CALENDAR_LIMIT);
});

test('finalize refuses a second calendar once the free allowance is used', async t => {
  const { client } = await freshDb(t);
  const quota = { baseLimit: 1, exempt: false };
  // Both registrations are taken BEFORE any gift is sent, so the refusal can
  // only come from the finalize-time guard, not from register-time.
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(2), quota), true);
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(3), quota), true);
  assert.equal((await finalizeSubmission(client, 'alice@example.test', giftBody(CODE(2)), SECRET, quota)).status, 201);
  assert.deepEqual(await finalizeSubmission(client, 'alice@example.test', giftBody(CODE(3)), SECRET, quota), { status: 402, error: 'quota-exceeded' });
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts'))[0].n, 1);
});

test('an exhausted allowance says quota-exceeded even when calendar 2 carries ready media', async t => {
  const { client } = await freshDb(t);
  const quota = { baseLimit: 1, exempt: false };
  const withMedia = code => ({
    ...giftBody(code),
    gifts: [
      { id: 1, date: '2026-12-19', content: { kind: 'photo', image: `media-${code}-photo-0001` } },
      ...giftBody(code).gifts.slice(1),
    ],
  });
  const withAudio = code => ({
    ...giftBody(code),
    gifts: [
      { id: 1, date: '2026-12-19', content: { kind: 'snow' } },
      { id: 2, date: '2026-12-20', content: { kind: 'bear', audio: `media-${code}-audio-0001` } },
      ...giftBody(code).gifts.slice(2),
    ],
  });
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(2), quota), true);
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(3), quota), true);
  // Give calendar 2 both a photo and a recording, uploaded and verified.
  for (const [id, kind, contentType] of [
    [`media-${CODE(3)}-photo-0001`, 'photo', 'image/jpeg'],
    [`media-${CODE(3)}-audio-0001`, 'audio', 'audio/mpeg'],
  ]) {
    await client.query(
      'INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status,size_bytes,sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, CODE(3), 'alice@example.test', kind, contentType, 'ready', 1024, 'a'.repeat(64)],
    );
  }
  assert.equal((await finalizeSubmission(client, 'alice@example.test', giftBody(CODE(2)), SECRET, quota)).status, 201);
  // Media is ready and valid — the only thing standing in the way is the allowance.
  for (const body of [withMedia(CODE(3)), withAudio(CODE(3))]) {
    assert.deepEqual(await finalizeSubmission(client, 'alice@example.test', body, SECRET, quota), { status: 402, error: 'quota-exceeded' });
  }
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts'))[0].n, 1);
});

test('registering a second calendar is refused before any submission row is created', async t => {
  const { client } = await freshDb(t);
  await sendCalendar(client, 'alice@example.test', CODE(2));
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(5), { baseLimit: 1, exempt: false }), 'quota-exceeded');
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.submissions'))[0].n, 1);
  // Registering the SAME code again is always allowed, even with no allowance.
  assert.equal(await registerSubmission(client, 'alice@example.test', CODE(2), { baseLimit: 1, exempt: false }), true);
});

test('replaying an already-succeeded finalize returns 201, not 402', async t => {
  const { client } = await freshDb(t);
  const first = await sendCalendar(client, 'alice@example.test', CODE(2));
  assert.equal(first.status, 201);
  const replay = await finalizeSubmission(client, 'alice@example.test', giftBody(CODE(2)), SECRET, { baseLimit: 1, exempt: false });
  assert.deepEqual(replay, { status: 201, giftCode: CODE(2) });
  const changed = await finalizeSubmission(client, 'alice@example.test', { ...giftBody(CODE(2)), recipientName: 'Someone else' }, SECRET, { baseLimit: 1, exempt: false });
  assert.deepEqual(changed, { status: 409, error: 'idempotency-conflict' });
});

test('two different codes finalized at once with one credit left: only one succeeds', async t => {
  const { client } = await freshDb(t);
  await registerSubmission(client, 'alice@example.test', CODE(6), { baseLimit: 1, exempt: false });
  await registerSubmission(client, 'alice@example.test', CODE(7), { baseLimit: 1, exempt: false });
  const [a, b] = await Promise.all([
    finalizeSubmission(client, 'alice@example.test', giftBody(CODE(6)), SECRET, { baseLimit: 1, exempt: false }),
    finalizeSubmission(client, 'alice@example.test', giftBody(CODE(7)), SECRET, { baseLimit: 1, exempt: false }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 402]);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts'))[0].n, 1);
});

test('exempt accounts are never blocked and are matched case-insensitively', async t => {
  const { client } = await freshDb(t);
  const env = { QUOTA_EXEMPT_EMAILS: 'Jolene@Example.test, melody@example.test' };
  assert.equal(isQuotaExempt(env, 'jolene@example.test'), true);
  assert.equal(isQuotaExempt(env, 'MELODY@EXAMPLE.TEST'), true);
  assert.equal(isQuotaExempt(env, 'mallory@example.test'), false);
  assert.equal(isQuotaExempt({}, 'jolene@example.test'), false);

  const exempt = { exempt: isQuotaExempt(env, 'jolene@example.test') };
  for (const n of [2, 3, 4]) assert.equal((await sendCalendar(client, 'jolene@example.test', CODE(n), exempt)).status, 201);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts'))[0].n, 3);
  // The quota API reports exempt accounts as unlimited, not as exhausted.
  const previous = process.env.QUOTA_EXEMPT_EMAILS;
  process.env.QUOTA_EXEMPT_EMAILS = env.QUOTA_EXEMPT_EMAILS;
  try {
    const shown = await readQuota(client, 'Jolene@Example.test');
    assert.equal(shown.exempt, true);
    assert.equal(shown.remaining, null);
    assert.equal(shown.limit, null);
    assert.equal(shown.used, 3);
    process.env.QUOTA_EXEMPT_EMAILS = '';
    const limited = await readQuota(client, 'jolene@example.test');
    assert.equal(limited.exempt, false);
    assert.equal(limited.remaining, 0);
  } finally {
    if (previous === undefined) delete process.env.QUOTA_EXEMPT_EMAILS;
    else process.env.QUOTA_EXEMPT_EMAILS = previous;
  }
  // A normal account still gets cut off at its limit, at finalize time.
  const normal = { baseLimit: 1, exempt: false };
  assert.equal(await registerSubmission(client, 'mallory@example.test', CODE(8), normal), true);
  assert.equal(await registerSubmission(client, 'mallory@example.test', CODE(9), normal), true);
  assert.equal((await finalizeSubmission(client, 'mallory@example.test', giftBody(CODE(8)), SECRET, normal)).status, 201);
  assert.equal((await finalizeSubmission(client, 'mallory@example.test', giftBody(CODE(9)), SECRET, normal)).status, 402);
});
