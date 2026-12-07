import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createPromoBatch, makePromoToken, promoTokenHash, readQuota, readQuotaRemaining, redeemPromoCode, DEFAULT_CALENDAR_LIMIT } from '../src/lib/promo-store.ts';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(file => file.endsWith('.sql')).sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  return {
    db,
    client: {
      query: async (text, values = []) => (await db.query(text, values)).rows,
      transaction: build => {
        const requests = build({ query: (text, values = []) => ({ text, values }) });
        return db.transaction(async tx => { const rows = []; for (const request of requests) rows.push((await tx.query(request.text, request.values)).rows); return rows; });
      },
    },
  };
}

const NOW = new Date(Date.now() + 60 * 1000); // one minute after issuing
const EXPIRY = new Date(Date.now() + 30 * 24 * 3600 * 1000); // always in the future, so issuing is valid
const LATER = new Date(Date.now() + 365 * 24 * 3600 * 1000);

test('promo token format and hashing', () => {
  const token = makePromoToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(token.length, 43);
  assert.equal(new Set(Array.from({ length: 50 }, makePromoToken)).size, 50);
  assert.equal(promoTokenHash(token).length, 64);
  assert.match(promoTokenHash(token), /^[0-9a-f]{64}$/);
  // Deterministic, and never the raw token.
  assert.equal(promoTokenHash(token), promoTokenHash(token));
  assert.notEqual(promoTokenHash(token), token);
  // Rejected shapes: wrong length, non-base64url chars, bad padding, non-strings.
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
  const { tokens } = await createPromoBatch(client, { batch: 'friends-1', label: '初代好友', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY });
  const token = tokens[0];

  const first = await redeemPromoCode(client, 'alice@example.test', token, NOW);
  assert.deepEqual(first, { outcome: 'claimed', bonusCalendars: 2 });

  // Same token, different account -> already-claimed, no extra credit.
  const second = await redeemPromoCode(client, 'bob@example.test', token, NOW);
  assert.equal(second.outcome, 'already-claimed');
  // Same token, same account (double click) -> already-claimed, still 2 credits total.
  const again = await redeemPromoCode(client, 'alice@example.test', token, NOW);
  assert.equal(again.outcome, 'already-claimed');

  const quota = await readQuota(client, 'alice@example.test');
  assert.equal(quota.bonus, 2);
  assert.equal(quota.limit, DEFAULT_CALENDAR_LIMIT + 2);
  assert.equal(quota.remaining, 3);
  assert.equal((await readQuota(client, 'bob@example.test')).bonus, 0);
});

test('two accounts racing the same token: only one wins', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await createPromoBatch(client, { batch: 'race', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY });
  const results = await Promise.all([
    redeemPromoCode(client, 'alice@example.test', tokens[0], NOW),
    redeemPromoCode(client, 'bob@example.test', tokens[0], NOW),
    redeemPromoCode(client, 'carol@example.test', tokens[0], NOW),
  ]);
  assert.equal(results.filter(result => result.outcome === 'claimed').length, 1);
  const winners = ['alice', 'bob', 'carol'].filter(name => results[['alice', 'bob', 'carol'].indexOf(name)].outcome === 'claimed');
  assert.equal((await readQuota(client, `${winners[0]}@example.test`)).bonus, 2);
  for (const loser of ['alice', 'bob', 'carol'].filter(name => name !== winners[0])) {
    assert.equal((await readQuota(client, `${loser}@example.test`)).bonus, 0);
  }
});

test('expired, unknown and malformed tokens give the same answer and grant nothing', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await createPromoBatch(client, { batch: 'old', count: 1, createdBy: 'jolene@example.test', expiresAt: new Date(Date.now() + 24 * 3600 * 1000) });
  // Force it into the past: issuing never allows an already-expired code.
  await client.query("UPDATE digixmas.promo_codes SET expires_at='2026-01-01T00:00:00Z' WHERE batch='old'");

  assert.equal((await redeemPromoCode(client, 'alice@example.test', tokens[0], LATER)).outcome, 'expired');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', 'not-a-token', NOW)).outcome, 'invalid');
  assert.equal((await redeemPromoCode(client, 'alice@example.test', makePromoToken(), NOW)).outcome, 'invalid');
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 0);

  // An expired code cannot be claimed even by a fresh account.
  assert.equal((await redeemPromoCode(client, 'bob@example.test', tokens[0], LATER)).outcome, 'expired');
  assert.equal((await client.query('SELECT claimed_by_email FROM digixmas.promo_codes'))[0].claimed_by_email, null);
});

test('the one-claim-per-account rule is enforced by the database too', async t => {
  const { db, client } = await freshDb(t);
  const first = await createPromoBatch(client, { batch: 'a', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY });
  const second = await createPromoBatch(client, { batch: 'b', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY });
  assert.equal((await redeemPromoCode(client, 'alice@example.test', first.tokens[0], NOW)).outcome, 'claimed');
  // Even with a brand-new valid token, Alice cannot claim twice.
  assert.equal((await redeemPromoCode(client, 'alice@example.test', second.tokens[0], NOW)).outcome, 'already-claimed');
  await assert.rejects(
    () => db.query("UPDATE digixmas.promo_codes SET claimed_by_email='ALICE@example.test',claimed_at=now() WHERE batch='b'"),
    /promo_codes_one_claim_per_account|duplicate key/,
  );
});

test('quotas add up and never go negative', async t => {
  const { client } = await freshDb(t);
  const one = await createPromoBatch(client, { batch: 'p1', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY });
  await redeemPromoCode(client, 'alice@example.test', one.tokens[0], NOW);
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 2);
  // A second promo code is refused: one bonus per account, by design.
  const two = await createPromoBatch(client, { batch: 'p2', count: 1, createdBy: 'jolene@example.test', bonusCalendars: 5, expiresAt: EXPIRY });
  assert.equal((await redeemPromoCode(client, 'alice@example.test', two.tokens[0], NOW)).outcome, 'already-claimed');
  // Credits still add up when granted by an admin row (e.g. manual top-up).
  await client.query("INSERT INTO digixmas.account_quotas (email,source,bonus_calendars) VALUES ('alice@example.test','admin',5)");
  assert.equal((await readQuota(client, 'alice@example.test')).bonus, 7);

  // Used calendars are counted from real gifts, so remaining shrinks correctly.
  for (const code of ['abcdefghijk2', 'abcdefghijk3']) {
    await client.query("INSERT INTO digixmas.submissions (gift_code, sender_email, status) VALUES ($1,'alice@example.test','succeeded')", [code]);
    await client.query("INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_name, completed_at) VALUES ($1,'alice@example.test','Friend',now())", [code]);
  }
  const quota = await readQuota(client, 'alice@example.test');
  assert.equal(quota.used, 2);
  assert.equal(quota.limit, 8);
  assert.equal(quota.remaining, 6);
  assert.equal(await readQuotaRemaining(client, 'alice@example.test'), 6);

  // Unfinished submissions do not count as used.
  await client.query("INSERT INTO digixmas.submissions (gift_code, sender_email, status) VALUES ('abcdefghijk4','alice@example.test','preparing')");
  assert.equal((await readQuota(client, 'alice@example.test')).used, 2);

  // A brand-new account is not below zero.
  assert.equal((await readQuota(client, 'nobody@example.test')).remaining, DEFAULT_CALENDAR_LIMIT);
});

test('batch issuing validates its input', async t => {
  const { client } = await freshDb(t);
  const base = { batch: 'ok', count: 1, createdBy: 'jolene@example.test', expiresAt: EXPIRY };
  await assert.rejects(() => createPromoBatch(client, { ...base, count: 0 }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, count: 501 }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, count: 1.5 }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, bonusCalendars: 0 }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, bonusCalendars: 21 }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, batch: '' }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, batch: 'x'.repeat(61) }), RangeError);
  await assert.rejects(() => createPromoBatch(client, { ...base, expiresAt: new Date('2020-01-01T00:00:00Z') }), RangeError);
  const many = await createPromoBatch(client, { ...base, count: 25, label: 'batch label' });
  assert.equal(many.tokens.length, 25);
  assert.equal(new Set(many.tokens).size, 25);
  // Only the hash is stored.
  const rows = await client.query('SELECT token_hash FROM digixmas.promo_codes');
  assert.equal(rows.length, 25);
  for (const row of rows) assert.equal(row.token_hash.includes(many.tokens[0]), false);
});
