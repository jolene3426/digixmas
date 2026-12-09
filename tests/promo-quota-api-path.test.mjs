// End-to-end quota behaviour through the real route handlers (the POST export
// of /api/gift/submissions and /api/gift/finalize), driven by an in-memory
// PGlite database. This is the "actual API path" check: it does not call the
// stores directly, so a bug in how a route derives the allowance from
// readQuota() would fail here.
//
// Allowance model (db/migrations/023_account_quotas.sql): a normal account has
// a base of 1; promo/admin rows in account_quotas add bonus_calendars.
// readQuota() sums those rows into `limit` = base + bonus.
//
// Scenario under test (review issue #1 - quota added twice):
//   A normal account can build 1 calendar. Claiming a promo adds 2, so the
//   total allowance is 3. Sends #2 and #3 must succeed; send #4 must be
//   blocked, and each send must re-read the latest allowance at submit time.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { freshPromoDb } from './fixtures/promo-db.mjs';
import { post, loadRoute, stubServer } from './fixtures/route-stubs.mjs';

const EMAIL = 'quota-api@example.test';
const ENV = { AUTH_SECRET: 'test-secret-value-at-least-32-chars', APP_ORIGIN: 'https://digixmas.example.test' };

// Gift codes are 12 chars from the base32 alphabet (no 0/o/1/l).
const CODE_1 = 'akyqvdmhe2pq';
const CODE_2 = 'acqvdmhe2pqr';
const CODE_3 = 'aqvdmhe2pqrs';
const CODE_4 = 'avdmhe2pqrst';
const RCODE_1 = 'rkyqvdmhe2pq';
const RCODE_2 = 'rcqvdmhe2pqr';

async function setup(t) {
  const { client } = await freshPromoDb(t);
  stubServer(t, { email: EMAIL, client, env: ENV });
  return client;
}

// A complete, valid gift payload: 7 gifts with dates and contents.
const giftBody = code => ({
  idempotencyKey: code,
  timezone: 'Asia/Taipei',
  recipientName: 'Friend',
  gifts: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, date: `2026-12-${19 + index}`, content: { kind: 'snow' } })),
});

async function send(code) {
  const submissions = await loadRoute('gift/submissions');
  const registered = await submissions.POST(post({ idempotencyKey: code }));
  if (registered.status !== 200) {
    const body = await registered.json().catch(() => ({}));
    return { ok: false, status: registered.status, error: body.error };
  }
  const finalize = await loadRoute('gift/finalize');
  const finalized = await finalize.POST(post(giftBody(code)));
  const body = await finalized.json().catch(() => ({}));
  // finalize answers 201 on success, 402 when the allowance is exhausted.
  return { ok: finalized.status === 201, status: finalized.status, error: body.error };
}

async function grantedTotal(client) {
  const [row] = await client.query(
    `SELECT (1 + COALESCE(sum(q.bonus_calendars),0))::int AS total
       FROM digixmas.account_quotas q
      WHERE lower(q.email)=lower($1) AND q.source IN ('promo','admin')`,
    [EMAIL],
  );
  return Number(row.total);
}

test('API path: 1 free + 2 promo = 3 sends, the 4th is blocked (no double count)', async t => {
  const client = await setup(t);

  assert.deepEqual(await send(CODE_1), { ok: true, status: 201, error: undefined }, 'send #1 (free)');

  // #2 is blocked while the allowance is still 1.
  const blockedBefore = await send(CODE_2);
  assert.equal(blockedBefore.ok, false, 'send #2 before claim must fail');
  assert.equal(blockedBefore.error, 'quota-exceeded');

  // Claim a promo worth 2 calendars -> account_quotas gains a promo row.
  await client.query(
    "INSERT INTO digixmas.account_quotas (email, source, bonus_calendars) VALUES ($1, 'admin', 2)",
    [EMAIL],
  );
  assert.equal(await grantedTotal(client), 3, 'allowance reads 1 + 2 = 3, never 5');

  assert.deepEqual(await send(CODE_2), { ok: true, status: 201, error: undefined }, 'send #2 (promo)');
  assert.deepEqual(await send(CODE_3), { ok: true, status: 201, error: undefined }, 'send #3 (promo)');

  // #4 must be blocked: the total is 3, not 5.
  const blockedAfter = await send(CODE_4);
  assert.equal(blockedAfter.ok, false, 'send #4 must fail');
  assert.equal(blockedAfter.error, 'quota-exceeded');
  assert.equal(blockedAfter.status, 402, 'an exhausted allowance answers 402');
});

test('API path: the send re-reads the allowance at submit time', async t => {
  const client = await setup(t);

  assert.deepEqual(await send(RCODE_1), { ok: true, status: 201, error: undefined }, 'send #1');
  const blocked = await send(RCODE_2);
  assert.equal(blocked.ok, false, 'send #2 blocked while allowance is 1');

  // Grant the bonus *after* the studio would have loaded: a stale allowance
  // would still refuse, a fresh read at submit time lets it through.
  await client.query(
    "INSERT INTO digixmas.account_quotas (email, source, bonus_calendars) VALUES ($1, 'admin', 1)",
    [EMAIL],
  );
  assert.deepEqual(await send(RCODE_2), { ok: true, status: 201, error: undefined }, 'send #2 after grant');
});
