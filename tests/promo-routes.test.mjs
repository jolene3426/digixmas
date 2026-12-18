const { test } = await import('node:test');
const { default: assert } = await import('node:assert/strict');
const { createHash } = await import('node:crypto');
const { freshPromoDb, issuePromo } = await import('./fixtures/promo-db.mjs');
const { stubServer, loadRoute, post } = await import('./fixtures/route-stubs.mjs');
const { DEFAULT_CALENDAR_LIMIT, makePromoToken, promoTokenHash, readQuota } = await import('../src/lib/promo-store.ts');
const { registerSubmission, finalizeWithQuota } = await import('../src/lib/submission-store.ts');

const ALICE = 'alice@example.test';
const BOB = 'bob@example.test';
const SECRET = 'route-test-secret-not-used-outside-tests';
const PAST = new Date(Date.now() - 60 * 1000);

async function statusRoute(t, options, body) {
  stubServer(t, options);
  const { POST } = await loadRoute('promo/status');
  const response = await POST(post(body));
  return { status: response.status, body: await response.json(), headers: response.headers };
}

async function claimRoute(t, options, body) {
  stubServer(t, options);
  const { POST } = await loadRoute('promo/claim');
  const response = await POST(post(body));
  return { status: response.status, body: await response.json() };
}

const CODE = n => `abcdefghijk${n}`;
const giftBody = code => ({
  idempotencyKey: code,
  timezone: 'Asia/Taipei',
  recipientName: 'Friend',
  gifts: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, date: `2026-12-${19 + index}`, content: { kind: 'snow' } })),
});
/** Total allowance an account gets after claiming the 2-calendar promo: 1 + 2.
 *  The routes pass this sum down and the store must NOT add the bonus again. */
const claimedRule = () => async () => ({ baseLimit: DEFAULT_CALENDAR_LIMIT + 2, exempt: false });

// --- /api/promo/status -----------------------------------------------------

test('status: a fresh link is valid before login and reports the bonus only', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  const reply = await statusRoute(t, { email: null, client }, { token: tokens[0] });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body, { state: 'valid', bonusCalendars: 2 });
});

test('status: expired, revoked, unknown and malformed tokens are told apart without leaking', async t => {
  const { client } = await freshPromoDb(t);
  const expired = await issuePromo(client, { batch: 'old', expiresAt: PAST });
  const revoked = await issuePromo(client, { batch: 'revoked' });
  // Revoking means expiring, exactly as the admin CLI does it.
  await client.query("UPDATE digixmas.promo_codes SET expires_at=now() - interval '1 second' WHERE batch='revoked'");
  assert.equal((await statusRoute(t, { email: null, client }, { token: expired.tokens[0] })).body.state, 'expired');
  assert.equal((await statusRoute(t, { email: null, client }, { token: revoked.tokens[0] })).body.state, 'expired');
  assert.deepEqual((await statusRoute(t, { email: null, client }, { token: makePromoToken() })).body, { state: 'invalid', bonusCalendars: null });
  assert.equal((await statusRoute(t, { email: null, client }, { token: 'not-a-token' })).body.state, 'invalid');
  // A claimed link is "claimed" for a stranger and "claimed-by-you" only for
  // the account that owns it.
  const { tokens } = await issuePromo(client, { batch: 'taken' });
  await client.query("UPDATE digixmas.promo_codes SET claimed_by_email='carol@example.test', claimed_at=now() WHERE batch='taken'");
  for (const email of [null, ALICE, BOB]) {
    const reply = await statusRoute(t, { email, client }, { token: tokens[0] });
    assert.equal(reply.body.state, 'claimed');
    assert.equal(JSON.stringify(reply.body).includes('carol'), false, 'the reply must never name the owner');
  }
  assert.equal((await statusRoute(t, { email: 'carol@example.test', client }, { token: tokens[0] })).body.state, 'claimed-by-you');
});

test('status: a missing or over-long token body is answered, not crashed on', async t => {
  const { client } = await freshPromoDb(t);
  assert.equal((await statusRoute(t, { email: null, client }, { token: '' })).status, 200);
  assert.equal((await statusRoute(t, { email: null, client }, { token: '***'.repeat(5000) })).status, 200);
  assert.equal((await statusRoute(t, { email: null, client }, 'not json')).status, 200);
  assert.equal((await statusRoute(t, { email: null, client }, { token: '' })).body.state, 'invalid');
});

test('status: never sends a cacheable, referrer-leaking or indexable reply', async t => {
  const { client } = await freshPromoDb(t);
  const reply = await statusRoute(t, { email: null, client }, { token: makePromoToken() });
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  assert.equal(reply.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(reply.headers.get('x-robots-tag'), 'noindex');
});

// --- /api/promo/claim ------------------------------------------------------

test('claim: a signed-out visitor gets 401 and the link stays untouched', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  const reply = await claimRoute(t, { email: null, client }, { token: tokens[0] });
  assert.equal(reply.status, 401);
  assert.equal((await client.query('SELECT claimed_by_email FROM digixmas.promo_codes'))[0].claimed_by_email, null);
  assert.equal((await readQuota(client, ALICE)).bonus, 0);
});

test('claim: one link gives 2 extra calendars, shown as 3 available', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  const reply = await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body, { state: 'claimed', bonusCalendars: 2 });
  const quota = await readQuota(client, ALICE);
  assert.equal(quota.limit, DEFAULT_CALENDAR_LIMIT + 2);
  assert.equal(quota.remaining, 3);
});

test('claim: a double click stays a success and never credits twice', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  stubServer(t, { email: ALICE, client });
  const { POST } = await loadRoute('promo/claim');
  const [first, second] = await Promise.all([POST(post({ token: tokens[0] })), POST(post({ token: tokens[0] }))]);
  const bodies = await Promise.all([first.json(), second.json()]);
  assert.deepEqual([first.status, second.status], [200, 200]);
  for (const body of bodies) assert.ok(['claimed', 'claimed-by-you'].includes(body.state), JSON.stringify(body));
  // And a third, strictly sequential retry is still idempotent.
  const third = await POST(post({ token: tokens[0] }));
  assert.equal(third.status, 200);
  assert.equal((await third.json()).state, 'claimed-by-you');
  const rows = await client.query('SELECT count(*)::int AS n FROM digixmas.account_quotas WHERE lower(email)=lower($1)', [ALICE]);
  assert.equal(rows[0].n, 1);
  assert.equal((await readQuota(client, ALICE)).bonus, 2);
});

test('claim: the email comes from the session, never from the body', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  await claimRoute(t, { email: ALICE, client }, { token: tokens[0], email: BOB });
  assert.equal((await readQuota(client, ALICE)).bonus, 2);
  assert.equal((await readQuota(client, BOB)).bonus, 0);
});

test('claim: an expired link is refused with 410 and grants nothing', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client, { expiresAt: PAST });
  const reply = await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  assert.equal(reply.status, 410);
  assert.equal(reply.body.state, 'expired');
  assert.equal((await readQuota(client, ALICE)).bonus, 0);
});

test('claim: a link someone else already took is refused without naming them', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  assert.equal((await claimRoute(t, { email: ALICE, client }, { token: tokens[0] })).status, 200);
  const reply = await claimRoute(t, { email: BOB, client }, { token: tokens[0] });
  assert.equal(reply.status, 409);
  assert.equal(reply.body.state, 'claimed');
  assert.equal(JSON.stringify(reply.body).includes(ALICE), false);
  assert.equal((await readQuota(client, BOB)).bonus, 0);
});

test('claim: a second link for the same account is refused as account-already-used', async t => {
  const { client } = await freshPromoDb(t);
  const first = await issuePromo(client, { batch: 'a' });
  const second = await issuePromo(client, { batch: 'b' });
  assert.equal((await claimRoute(t, { email: ALICE, client }, { token: first.tokens[0] })).status, 200);
  // The same address in different capitalisation must not sneak through.
  const reply = await claimRoute(t, { email: 'ALICE@Example.Test', client }, { token: second.tokens[0] });
  assert.equal(reply.status, 409);
  assert.equal(reply.body.state, 'account-already-used');
  assert.equal((await readQuota(client, ALICE)).bonus, 2);
  assert.equal((await client.query("SELECT claimed_by_email FROM digixmas.promo_codes WHERE batch='b'"))[0].claimed_by_email, null);
});

test('claim: a replayed claim from another tab still says claimed-by-you', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  const again = await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  assert.equal(again.status, 200);
  assert.ok(['claimed', 'claimed-by-you'].includes(again.body.state));
});

test('claim: unknown and malformed tokens are invalid, not errors', async t => {
  const { client } = await freshPromoDb(t);
  for (const token of [makePromoToken(), 'garbage', '']) {
    const reply = await claimRoute(t, { email: ALICE, client }, { token });
    assert.ok([400, 404].includes(reply.status), `${token} -> ${reply.status}`);
    assert.equal(reply.body.state, 'invalid');
  }
});

// --- the promo credit actually raises the allowance ------------------------

test('the claimed credit lets the account send 3 calendars, then stops at 402', async t => {
  const { client } = await freshPromoDb(t);
  await client.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Alice')", [ALICE]);
  const { tokens } = await issuePromo(client);
  assert.equal((await claimRoute(t, { email: ALICE, client }, { token: tokens[0] })).status, 200);
  for (const n of [2, 3, 4]) {
    assert.equal(await registerSubmission(client, ALICE, CODE(n), await claimedRule()()), true);
    assert.equal((await finalizeWithQuota(client, ALICE, giftBody(CODE(n)), SECRET, claimedRule(client))).status, 201);
  }
  assert.equal(await registerSubmission(client, ALICE, CODE(5), await claimedRule()()), 'quota-exceeded');
  assert.equal((await readQuota(client, ALICE)).remaining, 0);
});

test('the allowance is re-read at send time, so a just-claimed link counts', async t => {
  const { client } = await freshPromoDb(t);
  await client.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Alice')", [ALICE]);
  const { tokens } = await issuePromo(client);
  await registerSubmission(client, ALICE, CODE(2), { baseLimit: 1, exempt: false });
  await finalizeWithQuota(client, ALICE, giftBody(CODE(2)), SECRET, async () => ({ baseLimit: DEFAULT_CALENDAR_LIMIT, exempt: false }));
  // The studio still believed the allowance was used up (it had not refreshed),
  // so this send only succeeds because the link is claimed a moment before it.
  // The live allowance read inside finalize must win, mirroring the route's
  // readQuota() callback -- not a stale number captured by the studio.
  await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  let reads = 0;
  const liveRule = async () => {
    reads += 1;
    return { baseLimit: (await readQuota(client, ALICE)).limit ?? DEFAULT_CALENDAR_LIMIT, exempt: false };
  };
  assert.equal(await registerSubmission(client, ALICE, CODE(3), await liveRule()), true);
  const result = await finalizeWithQuota(client, ALICE, giftBody(CODE(3)), SECRET, liveRule);
  assert.equal(result.status, 201);
  assert.equal(reads, 2);
});

test('register allows exactly the base plus promo credit and then answers quota-exceeded', async t => {
  const { client } = await freshPromoDb(t);
  await client.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Alice')", [ALICE]);
  const { tokens } = await issuePromo(client, { batch: 'one', bonus: 2 });
  assert.equal((await claimRoute(t, { email: ALICE, client }, { token: tokens[0] })).status, 200);
  // The route passes the *total* allowance it read (plan 1 + bonus 2 = 3); the
  // store must not add the bonus again, or the 4th send would slip through.
  assert.equal((await readQuota(client, ALICE)).limit, 3);
  for (const n of [2, 3, 4]) {
    assert.equal(await registerSubmission(client, ALICE, CODE(n), await claimedRule()()), true);
    await finalizeWithQuota(client, ALICE, giftBody(CODE(n)), SECRET, claimedRule(client));
  }
  assert.equal(await registerSubmission(client, ALICE, CODE(5), await claimedRule()()), 'quota-exceeded');
});

// --- storage and logging ---------------------------------------------------

test('no table stores the raw token: only its sha256', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client, { count: 2 });
  await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  const tables = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='digixmas'");
  let textColumns = 0;
  for (const { table_name: table } of tables) {
    const columns = await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='digixmas' AND table_name=$1 AND data_type IN ('text','character varying')",
      [table],
    );
    for (const { column_name: column } of columns) {
      textColumns += 1;
      for (const token of tokens) {
        const leaks = await client.query(`SELECT count(*)::int AS n FROM digixmas."${table}" WHERE "${column}" = $1`, [token]);
        assert.equal(leaks[0].n, 0, `raw token found in digixmas.${table}.${column}`);
      }
    }
  }
  assert.ok(textColumns > 10, 'the scan must actually have covered the schema');
  const stored = await client.query('SELECT token_hash FROM digixmas.promo_codes ORDER BY id');
  assert.deepEqual(stored.map(row => row.token_hash), tokens.map(token => createHash('sha256').update(Buffer.from(token, 'base64url')).digest('hex')));
  assert.ok(stored.some(row => row.token_hash === promoTokenHash(tokens[0])));
});

test('status and claim never log the token or the email', async t => {
  const { client } = await freshPromoDb(t);
  const { tokens } = await issuePromo(client);
  const logged = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = console[method];
    console[method] = (...args) => { logged.push(args.map(String).join(' ')); };
    t.after(() => { console[method] = original; });
  }
  await statusRoute(t, { email: null, client }, { token: tokens[0] });
  await claimRoute(t, { email: ALICE, client }, { token: tokens[0] });
  await claimRoute(t, { email: BOB, client }, { token: tokens[0] });
  const all = logged.join('\n');
  assert.equal(all.includes(tokens[0]), false, 'a token was written to the log');
  assert.equal(all.includes(promoTokenHash(tokens[0])), false, 'a token hash was written to the log');
  assert.equal(all.toLowerCase().includes(ALICE), false, 'an email address was written to the log');
});
