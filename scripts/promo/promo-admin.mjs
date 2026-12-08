#!/usr/bin/env node
// Promo link administration. Runs outside the app on purpose: there is no
// public admin API, and raw tokens must never travel through a web request.
//
//   PROMO_DATABASE_URL=... node scripts/promo/promo-admin.mjs create \
//     --batch friends-2026-12 --count 25 --confirm-host <db-host>
//
//   PROMO_DATABASE_URL=... node scripts/promo/promo-admin.mjs revoke \
//     --batch friends-2026-12 --confirm-host <db-host>
//
//   PROMO_DATABASE_URL=... node scripts/promo/promo-admin.mjs stats \
//     [--batch friends-2026-12]
//
// Only PROMO_DATABASE_URL is read -- never the app's DATABASE_URL -- so a
// mistyped command can only ever reach the database you named explicitly.
//
// This script is deliberately outside the app's dependencies, so install the
// driver once before using it:  npm install --no-save pg
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BONUS = 2;
const VALID_DAYS = 7;
const MAX_COUNT = 500;
const SCHEMA = 'digixmas';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

function assertTargetDatabase({ requireConfirmHost = true } = {}) {
  const databaseUrl = process.env.PROMO_DATABASE_URL;
  if (!databaseUrl) fail('PROMO_DATABASE_URL is not set (this script never falls back to DATABASE_URL)');
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    fail('PROMO_DATABASE_URL is not a valid URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') fail('PROMO_DATABASE_URL must be a postgres:// URL');
  const expected = arg('confirm-host');
  if (requireConfirmHost && !expected) fail('--confirm-host <host> is required, so a wrong database can never be written to');
  if (expected && expected !== url.hostname) fail(`--confirm-host does not match the database host in PROMO_DATABASE_URL (host is ${url.hostname})`);
  return { host: url.hostname };
}

async function connect() {
  const databaseUrl = process.env.PROMO_DATABASE_URL;
  if (!databaseUrl) fail('PROMO_DATABASE_URL is not set');
  let pg;
  try {
    pg = await import('pg');
  } catch {
    fail('the "pg" package is not installed; run npm install --no-save pg');
  }
  const client = new pg.default.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: true } });
  await client.connect();
  await client.query('BEGIN');
  return client;
}

/** sha256 hex of the raw 32 bytes; the only form ever stored. */
function makeToken() {
  const bytes = randomBytes(32);
  return { token: bytes.toString('base64url'), hash: createHash('sha256').update(bytes).digest('hex') };
}

/**
 * Core batch operations, exported so tests can drive them against PGlite
 * with a pg-shaped client ({ query(text, values) -> { rows, rowCount } }).
 * The CLI below owns connecting, transactions and file output; these own
 * only the SQL, so the tested code is the shipped code.
 */
export async function createPromoBatch(client, { batch, count, label = null, createdBy = 'cli', expiresAt }) {
  const rows = Array.from({ length: count }, () => makeToken());
  for (const row of rows) {
    await client.query(
      `INSERT INTO ${SCHEMA}.promo_codes (token_hash, batch, label, created_by, bonus_calendars, expires_at) VALUES ($1,$2,$3,$4,$5,$6)`,
      [row.hash, batch, label ?? null, createdBy, BONUS, expiresAt],
    );
  }
  return rows;
}

export async function revokePromoBatch(client, batch) {
  // Expire rather than delete: the row (and its batch history) stays for
  // auditing, it simply stops being redeemable. Already-claimed links are
  // left exactly as they are.
  const result = await client.query(
    `UPDATE ${SCHEMA}.promo_codes SET expires_at = now() WHERE batch=$1 AND claimed_by_email IS NULL AND expires_at > now()`,
    [batch],
  );
  return result.rowCount ?? result.rows?.length ?? 0;
}

/**
 * Counts only -- never tokens, hashes or claimant emails. With no batch,
 * one row per batch so a whole campaign can be eyeballed at once.
 */
export async function readPromoStats(client, batch = null) {
  const result = await client.query(
    `SELECT batch,
            count(*)::int AS total,
            count(*) FILTER (WHERE claimed_by_email IS NOT NULL)::int AS claimed,
            count(*) FILTER (WHERE claimed_by_email IS NULL AND expires_at > now())::int AS active,
            count(*) FILTER (WHERE claimed_by_email IS NULL AND expires_at <= now())::int AS expired
       FROM ${SCHEMA}.promo_codes
      WHERE ($1::text IS NULL OR batch = $1)
      GROUP BY batch
      ORDER BY batch`,
    [batch],
  );
  return result.rows.map(row => ({
    batch: row.batch,
    total: Number(row.total),
    claimed: Number(row.claimed),
    active: Number(row.active),
    expired: Number(row.expired),
  }));
}

async function create() {
  const batch = arg('batch');
  const count = Number(arg('count'));
  const label = arg('label');
  if (!batch || !/^[A-Za-z0-9._-]{1,60}$/.test(batch)) fail('--batch must be 1-60 characters of A-Z a-z 0-9 . _ -');
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) fail(`--count must be an integer between 1 and ${MAX_COUNT}`);
  if (label && label.length > 80) fail('--label must be at most 80 characters');
  const base = arg('origin') ?? 'https://digi-xmas.com';
  const { host } = assertTargetDatabase();
  // A fixed 7-day life, stamped from this machine's clock as an absolute
  // timestamp; the database only compares it, it never generates it.
  const expiresAt = new Date(Date.now() + VALID_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const createdBy = process.env.USER ? `${process.env.USER}@cli` : 'cli';

  const client = await connect();
  let rows;
  try {
    // One transaction for the whole batch: either every link exists or none do.
    rows = await createPromoBatch(client, { batch, count, label, createdBy, expiresAt });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await client.end().catch(() => {});
    fail(`batch rolled back, nothing was written: ${error.message}`);
  }
  await client.end();

  const dir = resolve(ROOT, 'promo-out');
  mkdirSync(dir, { recursive: true });
  const file = resolve(arg('out') ?? resolve(dir, `${batch}.csv`));
  const lines = ['token,url,expires_at', ...rows.map(row => `${row.token},${base.replace(/\/$/, '')}/promo/${row.token},${expiresAt}`)];
  // 0600: the raw links are the only copy that will ever exist.
  // 'wx' refuses to overwrite: a re-run with the same batch name would
  // otherwise silently destroy the only copy of the previous batch's links.
  try {
    writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    await client.end().catch(() => {});
    fail(
      error.code === 'EEXIST'
        ? `${file} already exists; ${rows.length} link(s) for batch "${batch}" are already in the database but were NOT saved. Re-run with --out <new-path> to keep both, or revoke batch "${batch}" first.`
        : `could not write ${file}: ${error.message}. The ${rows.length} link(s) for batch "${batch}" exist in the database but were NOT saved.`,
    );
  }
  console.log(`created ${rows.length} promo links in batch "${batch}" (expires ${expiresAt})`);
  console.log(`links written to ${file} (0600) -- copy them now, they cannot be recovered later`);
  console.log(`database host: ${host}`);
}

async function revoke() {
  const batch = arg('batch');
  if (!batch) fail('--batch is required');
  assertTargetDatabase();
  const client = await connect();
  try {
    const revoked = await revokePromoBatch(client, batch);
    await client.query('COMMIT');
    console.log(`revoked ${revoked} unclaimed link(s) in batch "${batch}" (expired, not deleted); claimed links are left untouched`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await client.end().catch(() => {});
    fail(`revoke failed, nothing changed: ${error.message}`);
  }
  await client.end();
}

async function stats() {
  const batch = arg('batch');
  if (batch && !/^[A-Za-z0-9._-]{1,60}$/.test(batch)) fail('--batch must be 1-60 characters of A-Z a-z 0-9 . _ -');
  // Read-only, so --confirm-host is not required; if given it must still match.
  const { host } = assertTargetDatabase({ requireConfirmHost: false });
  const client = await connect();
  try {
    const rows = await readPromoStats(client, batch);
    await client.query('COMMIT');
    if (rows.length === 0) console.log(batch ? `no promo links in batch "${batch}"` : 'no promo links yet');
    for (const row of rows) {
      console.log(`batch "${row.batch}": total ${row.total}, claimed ${row.claimed}, active ${row.active}, expired ${row.expired}`);
    }
    console.log(`database host: ${host}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await client.end().catch(() => {});
    fail(`stats failed: ${error.message}`);
  }
  await client.end();
}

// Only run as a CLI when invoked directly; tests import the core operations.
const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const command = process.argv[2];
  if (command === 'create') await create();
  else if (command === 'revoke') await revoke();
  else if (command === 'stats') await stats();
  else fail('usage: promo-admin.mjs <create|revoke|stats> --batch <name> --confirm-host <db-host> [--count N] [--label L] [--origin URL] [--out CSV path]');
}
