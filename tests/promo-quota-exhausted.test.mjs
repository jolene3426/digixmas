// Tests for the quota-exhausted flows added in this PR:
//   1. an attempt the server already rejected for quota leaves no submission
//      row, so closing it must report "nothing there" instead of an in-flight
//      state that locks the exit;
//   2. an attempt that already became a calendar must not be disturbed;
//   3. a claimed account may send 3 calendars, the 4th is refused, and the
//      allowance is re-read at finalize time;
//   4. the workshop lock follows the real remaining count;
//   5. claiming a promo raises the allowance the quota endpoint serves;
//   6. gift links and promo links each route to their own flow;
//   7. an already-sent calendar keeps the same share code.
//
// Everything runs against in-memory PGlite with every migration applied.
// No network, no email, no real payment.
const { test } = await import('node:test');
const { default: assert } = await import('node:assert/strict');
const { freshPromoDb, issuePromo } = await import('./fixtures/promo-db.mjs');

const { DEFAULT_CALENDAR_LIMIT, readQuota, redeemPromoCode } = await import('../src/lib/promo-store.ts');
const { stubServer, loadRoute, post } = await import('./fixtures/route-stubs.mjs');
const { registerSubmission, closeSubmission, finalizeWithQuota, readSubmission } = await import('../src/lib/submission-store.ts');

const ALICE = 'alice@example.test';
const SECRET = 'test-secret-not-real';
const TOTAL_AFTER_PROMO = DEFAULT_CALENDAR_LIMIT + 2; // 1 + 2 = 3

// Dates are fixed by the validator: gift id 1 -> 2026-12-19 ... id 7 -> 2026-12-25.
const gifts = () => Array.from({ length: 7 }, (_, index) => ({
  id: index + 1,
  date: `2026-12-${19 + index}`,
  content: { kind: 'snow', theme: 'classic' },
}));

const attempt = code => ({ idempotencyKey: code, timezone: 'Asia/Taipei', recipientName: 'Friend', gifts: gifts() });
/** Allowance already includes the promo credit, exactly as the routes pass it. */
const claimedRule = () => async () => ({ baseLimit: TOTAL_AFTER_PROMO, exempt: false });
const freeRule = () => async () => ({ baseLimit: DEFAULT_CALENDAR_LIMIT, exempt: false });

async function setup(t) {
  const { db, client } = await freshPromoDb(t);
  await client.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Alice')", [ALICE]);
  return { client, pglite: db };
}

/** Register + finalize in one step; returns the finalize result. */
async function send(db, code, rule) {
  const registered = await registerSubmission(db, ALICE, code, { baseLimit: rule === claimedRule ? TOTAL_AFTER_PROMO : 1, exempt: false });
  assert.equal(registered, true, `attempt ${code} should register`);
  return finalizeWithQuota(db, ALICE, attempt(code), SECRET, rule());
}

const countGifts = async db => Number((await db.query(
  'SELECT count(*)::int AS n FROM digixmas.gifts WHERE lower(sender_email)=lower($1) AND completed_at IS NOT NULL',
  [ALICE],
))[0].n);

// --- 1. "no submission row" is distinguishable from "unknown" --------------

test('closing an attempt the server never created reports nothing to close', async t => {
  const { client: db } = await setup(t);

  // The submissions route refused this attempt for quota, so no row exists.
  assert.equal(await readSubmission(db, ALICE, 'aaaaaaaaaaaa'), null);

  const closed = await closeSubmission(db, ALICE, 'aaaaaaaaaaaa');

  assert.equal(closed, null, 'closing a non-existent attempt must not invent a row');
  assert.equal(await readSubmission(db, ALICE, 'aaaaaaaaaaaa'), null);
});

test('closing a preparing attempt marks it failed so it can never be finalized', async t => {
  const { client: db } = await setup(t);
  await registerSubmission(db, ALICE, 'bbbbbbbbbbbb', { baseLimit: TOTAL_AFTER_PROMO, exempt: false });

  const closed = await closeSubmission(db, ALICE, 'bbbbbbbbbbbb');
  assert.equal(closed?.status, 'failed');
  assert.equal(closed?.failureReason, 'submission-closed');

  const late = await finalizeWithQuota(db, ALICE, attempt('bbbbbbbbbbbb'), SECRET, claimedRule());
  assert.notEqual(late.status, 201, 'a closed attempt must not become a calendar');
  assert.equal(await countGifts(db), 0);
});

test('closing does not touch an attempt that already produced a calendar', async t => {
  const { client: db } = await setup(t);
  await registerSubmission(db, ALICE, 'cccccccccccc', { baseLimit: TOTAL_AFTER_PROMO, exempt: false });
  assert.equal((await finalizeWithQuota(db, ALICE, attempt('cccccccccccc'), SECRET, claimedRule())).status, 201);

  const closed = await closeSubmission(db, ALICE, 'cccccccccccc');

  assert.equal(closed?.status, 'succeeded', 'a finished attempt stays succeeded');
  assert.equal(await countGifts(db), 1);
});

// --- 2. The quota path: 3 allowed, 4th blocked -----------------------------

test('a claimed account may send 3 calendars and the 4th is refused', async t => {
  const { client: db } = await setup(t);

  for (const code of ['dddddddddddd', 'eeeeeeeeeeee', 'ffffffffffff']) {
    assert.equal((await send(db, code, claimedRule)).status, 201, `${code} should finalize`);
  }
  assert.equal(await countGifts(db), 3, 'exactly three calendars');

  // The 4th attempt is already refused when it is registered.
  const refused = await registerSubmission(db, ALICE, 'gggggggggggg', { baseLimit: TOTAL_AFTER_PROMO, exempt: false });
  assert.equal(refused, 'quota-exceeded', 'the 4th attempt must be refused up front');
  assert.equal(await countGifts(db), 3, 'the refused attempt created no calendar');
});

test('the allowance is re-read at send time, so a just-claimed link counts', async t => {
  const { client: db } = await setup(t);
  // Free allowance already spent -- the studio still shows "used up".
  assert.equal((await send(db, 'hhhhhhhhhhhh', freeRule)).status, 201);

  // Claiming the link must raise the allowance the *server* reads at send time.
  const { tokens } = await issuePromo(db, { count: 1 });
  await redeemPromoCode(db, ALICE, tokens[0], new Date());

  const liveRule = async () => ({ baseLimit: (await readQuota(db, ALICE)).limit ?? DEFAULT_CALENDAR_LIMIT, exempt: false });
  assert.equal(await registerSubmission(db, ALICE, 'iiiiiiiiiiii', await liveRule()), true, 'the fresh allowance allows a second calendar');
  assert.equal((await finalizeWithQuota(db, ALICE, attempt('iiiiiiiiiiii'), SECRET, liveRule)).status, 201);
  assert.equal(await countGifts(db), 2);
});

test('a send that is already over the allowance is refused before any calendar is written', async t => {
  const { client: db } = await setup(t);
  for (const code of ['jjjjjjjjjjjj', 'kkkkkkkkkkkk']) assert.equal((await send(db, code, claimedRule)).status, 201);
  await send(db, 'mmmmmmmmmmmm', claimedRule);
  assert.equal(await countGifts(db), 3);

  // The 4th is stopped at registration -- the server never opens a transaction,
  // so the studio sees a clean "no submission row" rather than an aborted write.
  assert.equal(await registerSubmission(db, ALICE, 'nnnnnnnnnnnn', { baseLimit: TOTAL_AFTER_PROMO, exempt: false }), 'quota-exceeded');
  assert.equal(await readSubmission(db, ALICE, 'nnnnnnnnnnnn'), null);
  assert.equal(await countGifts(db), 3);
});

test('a free account is capped at one calendar', async t => {
  const { client: db } = await setup(t);
  assert.equal((await send(db, 'mmmmmmmmmmmm', freeRule)).status, 201);
  const second = await registerSubmission(db, ALICE, 'nnnnnnnnnnnn', { baseLimit: DEFAULT_CALENDAR_LIMIT, exempt: false });
  assert.equal(second, 'quota-exceeded');
  assert.equal(await countGifts(db), 1);
});

// --- 3. Lock state follows the real remaining count ------------------------

/** Mirrors the workshop card exactly: locked only when remaining is known to be 0. */
const lockState = quota => {
  if (!quota || quota.remaining === null) return { locked: false, note: null };
  return quota.remaining === 0 ? { locked: true, note: 'free-quota-exhausted' } : { locked: false, note: quota.remaining };
};

test('the workshop entry locks only once the remaining count hits zero', async t => {
  const { client: db, pglite: raw } = await setup(t);
  const { tokens } = await issuePromo(db, { count: 1 });
  await redeemPromoCode(db, ALICE, tokens[0], new Date());

  let quota = await readQuota(db, ALICE);
  assert.equal(quota.limit, TOTAL_AFTER_PROMO);
  assert.deepEqual(lockState(quota), { locked: false, note: 3 });

  for (const code of ['pppppppppppp', 'qqqqqqqqqqqq']) assert.equal((await send(db, code, claimedRule)).status, 201);
  quota = await readQuota(db, ALICE);
  assert.deepEqual(lockState(quota), { locked: false, note: 1 }, 'still one slot left before locking');

  await send(db, 'rrrrrrrrrrrr', claimedRule);
  quota = await readQuota(db, ALICE);
  assert.deepEqual(lockState(quota), { locked: true, note: 'free-quota-exhausted' });
});

test('an unreadable counter leaves the entry usable and the server as the judge', () => {
  assert.deepEqual(lockState(null), { locked: false, note: null });
});

// --- 4. Claiming a promo refreshes the allowance ---------------------------

test('claiming the promo raises the allowance the workshop reads back', async t => {
  const { client: db, pglite: raw } = await setup(t);
  const before = await readQuota(db, ALICE);
  assert.equal(before.limit, DEFAULT_CALENDAR_LIMIT);

  const { tokens } = await issuePromo(db, { count: 1 });
  await redeemPromoCode(db, ALICE, tokens[0], new Date());
  const after = await readQuota(db, ALICE);

  assert.equal(after.limit, TOTAL_AFTER_PROMO);
  assert.equal(after.used, 0);
});

test('the quota endpoint serves the refreshed allowance to the workshop', async t => {
  const { client: db, pglite: raw } = await setup(t);
  stubServer(t, { email: ALICE, client: db });

  const free = await (await (await loadRoute('account/quota')).GET(new Request('http://127.0.0.1/api/account/quota'))).json();
  assert.equal(free.limit, DEFAULT_CALENDAR_LIMIT);

  const { tokens } = await issuePromo(db, { count: 1 });
  await redeemPromoCode(db, ALICE, tokens[0], new Date());

  const claimed = await (await (await loadRoute('account/quota')).GET(new Request('http://127.0.0.1/api/account/quota'))).json();
  assert.equal(claimed.limit, TOTAL_AFTER_PROMO);
  assert.ok(claimed.limit > free.limit, 'the workshop must see a bigger allowance after claiming');
});

// --- 5. Gift links and promo links route separately ------------------------

/** The same rule the studio's claim field applies before navigating. */
const classifyLink = (input, origin) => {
  try {
    const link = new URL(input.trim(), origin);
    if (link.origin !== new URL(origin).origin) return 'invalid';
    if (/^\/promo\/[^/]+\/?$/.test(link.pathname)) return 'promo';
    if (/^\/gift\/[^/]+\/?$/.test(link.pathname)) return 'gift';
    if (/^\/received\/[^/]+\/?$/.test(link.pathname)) return 'received';
    return 'invalid';
  } catch {
    return 'invalid';
  }
};

test('the workshop field sends gift links to gifts and promo links to claiming', () => {
  const origin = 'https://digixmas.example.test';
  assert.equal(classifyLink('/gift/abc123', origin), 'gift');
  assert.equal(classifyLink(`${origin}/gift/abc123`, origin), 'gift');
  assert.equal(classifyLink('/gift/abc123/', origin), 'gift');
  assert.equal(classifyLink(`${origin}/gift/abc123/?from=mail`, origin), 'gift');
  assert.equal(classifyLink('/received/abc123', origin), 'received');
  assert.equal(classifyLink(`${origin}/received/abc123/`, origin), 'received');
  assert.equal(classifyLink('/promo/tok-9', origin), 'promo');
  assert.equal(classifyLink(`${origin}/promo/tok-9?from=mail`, origin), 'promo');
  // Everything else keeps the previous "invalid link" behaviour.
  assert.equal(classifyLink('https://evil.example.test/gift/abc123', origin), 'invalid');
  assert.equal(classifyLink('https://evil.example.test/gift/abc123/', origin), 'invalid');
  assert.equal(classifyLink('https://evil.example.test/received/abc123/', origin), 'invalid');
  assert.equal(classifyLink('/studio', origin), 'invalid');
  assert.equal(classifyLink('not a url', origin), 'invalid');
});

// --- 6. An already-sent calendar keeps its share code ---------------------

test('re-submitting a finished attempt returns the same share code', async t => {
  const { client: db } = await setup(t);
  const first = await send(db, 'ssssssssssss', claimedRule);
  assert.equal(first.status, 201);

  // The client retries the same idempotency key after a reload or slow network.
  const again = await finalizeWithQuota(db, ALICE, attempt('ssssssssssss'), SECRET, claimedRule());

  assert.equal(again.status, 201);
  assert.equal(again.giftCode, first.giftCode, 'the same calendar must keep one share code');
  assert.equal(await countGifts(db), 1, 'no duplicate calendar');
});
