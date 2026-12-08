import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createPromoBatch, readPromoStats, revokePromoBatch } from '../scripts/promo/promo-admin.mjs';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(file => file.endsWith('.sql')).sort();
const FUTURE = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
const PAST = new Date(Date.now() - 3600 * 1000).toISOString();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  // pg-shaped adapter: the CLI script speaks { rows, rowCount }, PGlite
  // answers { rows, affectedRows }.
  const client = {
    query: async (text, values = []) => {
      const result = await db.query(text, values);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
  };
  return { db, client };
}

test('create stores only sha256 hashes, one row per link, all in the batch', async t => {
  const { client } = await freshDb(t);
  const rows = await createPromoBatch(client, { batch: 'friends', count: 3, label: 'test', createdBy: 'jolene@cli', expiresAt: FUTURE });
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map(row => row.token)).size, 3);

  const stored = (await client.query('SELECT token_hash, batch, label, created_by, bonus_calendars FROM digixmas.promo_codes ORDER BY id')).rows;
  assert.equal(stored.length, 3);
  for (const [index, row] of stored.entries()) {
    assert.equal(row.batch, 'friends');
    assert.equal(row.label, 'test');
    assert.equal(row.created_by, 'jolene@cli');
    assert.equal(Number(row.bonus_calendars), 2);
    // The stored value is the hash of the raw token bytes, never the token.
    assert.equal(row.token_hash, createHash('sha256').update(Buffer.from(rows[index].token, 'base64url')).digest('hex'));
    assert.notEqual(row.token_hash, rows[index].token);
  }
});

test('stats counts total / claimed / active / expired per batch, without leaking tokens', async t => {
  const { client } = await freshDb(t);
  await createPromoBatch(client, { batch: 'friends', count: 3, expiresAt: FUTURE });
  await createPromoBatch(client, { batch: 'old', count: 2, expiresAt: PAST });
  await client.query(
    "UPDATE digixmas.promo_codes SET claimed_by_email='alice@example.test', claimed_at=now() WHERE id = (SELECT min(id) FROM digixmas.promo_codes WHERE batch='friends')",
  );

  assert.deepEqual(await readPromoStats(client, 'friends'), [
    { batch: 'friends', total: 3, claimed: 1, active: 2, expired: 0 },
  ]);
  assert.deepEqual(await readPromoStats(client), [
    { batch: 'friends', total: 3, claimed: 1, active: 2, expired: 0 },
    { batch: 'old', total: 2, claimed: 0, active: 0, expired: 2 },
  ]);
  assert.deepEqual(await readPromoStats(client, 'no-such-batch'), []);
  assert.doesNotMatch(JSON.stringify(await readPromoStats(client)), /token|hash|@example\.test/i);
});

test('revoke expires only unclaimed, still-active links and keeps claimed ones', async t => {
  const { client } = await freshDb(t);
  await createPromoBatch(client, { batch: 'friends', count: 3, expiresAt: FUTURE });
  await createPromoBatch(client, { batch: 'old', count: 1, expiresAt: PAST });
  await client.query(
    "UPDATE digixmas.promo_codes SET claimed_by_email='alice@example.test', claimed_at=now() WHERE id = (SELECT min(id) FROM digixmas.promo_codes WHERE batch='friends')",
  );

  assert.equal(await revokePromoBatch(client, 'friends'), 2);
  assert.deepEqual(await readPromoStats(client, 'friends'), [
    { batch: 'friends', total: 3, claimed: 1, active: 0, expired: 2 },
  ]);
  // The claimed link keeps its original expiry; revoking again is a no-op,
  // and other batches are untouched.
  const [claimed] = (await client.query("SELECT expires_at FROM digixmas.promo_codes WHERE claimed_by_email IS NOT NULL")).rows;
  assert.equal(new Date(claimed.expires_at).toISOString(), FUTURE);
  assert.equal(await revokePromoBatch(client, 'friends'), 0);
  assert.deepEqual(await readPromoStats(client, 'old'), [
    { batch: 'old', total: 1, claimed: 0, active: 0, expired: 1 },
  ]);
});
