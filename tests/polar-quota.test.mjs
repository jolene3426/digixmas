import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { hasActivePaidOrder } from '../src/lib/polar-store.ts';
import { readQuota } from '../src/lib/promo-store.ts';
import { registerSubmission, finalizeSubmission } from '../src/lib/submission-store.ts';
import { submissionErrorKind } from '../src/app/studio/unified-submission.ts';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  return {
    db,
    client: {
      query: async (text, values = []) => (await db.query(text, values)).rows,
      transaction: async build => db.transaction(tx => runStatements(build, tx)),
    },
  };
}

function runStatements(build, tx) {
  const query = (text, values = []) => tx.query(text, values);
  const built = build({ query });
  return (async () => {
    const results = Array.isArray(built) ? await Promise.all(built) : await built;
    const rows = Array.isArray(results) ? results : [results];
    return rows.map(result => (result?.rows ?? []).map(row => row));
  })();
}

const SECRET = 'test-secret-not-a-real-one';
const ACCOUNT = 'jolene@example.test';
const CODE = (n) => `giftcs${'abcdefghij'[n - 1]}aaaaa`.slice(0, 12);
const giftBody = (code) => ({
  idempotencyKey: code,
  timezone: 'Asia/Taipei',
  recipientName: 'Friend',
  gifts: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, date: `2026-12-${19 + index}`, content: { kind: 'snow' } })),
});

async function seedCalendar(db, giftCode, email = ACCOUNT) {
  await db.query(
    "INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_email, completed_at) VALUES ($1,$2,'r@example.test',now())",
    [giftCode, email],
  );
}

async function seedOrder(db, id, email, status) {
  await db.query(
    "INSERT INTO digixmas.polar_orders (id, account_email, checkout_id, product_id, amount, currency, status, paid_at) VALUES ($1,$2,'checkout-1','prod_test_123',299,'USD',$3,now())",
    [id, email, status],
  );
}

/** 付費帳號的額度參數：和兩支 route 一樣，把付款併進 exempt。 */
async function paidQuota(client, email) {
  return { baseLimit: 1, exempt: await hasActivePaidOrder(client, email) };
}

// ── hasActivePaidOrder ────────────────────────────────────────────────────

test('沒有付款紀錄時不算已付款', async t => {
  const { client } = await freshDb(t);
  assert.equal(await hasActivePaidOrder(client, ACCOUNT), false);
});

test('一筆 paid 訂單就是已付款；別的帳號的不算', async t => {
  const { client } = await freshDb(t);
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');
  await seedOrder(client, 'order-2', 'other@example.test', 'paid');
  assert.equal(await hasActivePaidOrder(client, ACCOUNT), true);
  assert.equal(await hasActivePaidOrder(client, 'other@example.test'), true);
  assert.equal(await hasActivePaidOrder(client, 'nobody@example.test'), false);
});

test('全額退款後付款失效；部分退款仍視為有效', async t => {
  const { client } = await freshDb(t);
  await seedOrder(client, 'order-1', ACCOUNT, 'refunded');
  assert.equal(await hasActivePaidOrder(client, ACCOUNT), false);
  await seedOrder(client, 'order-2', 'bob@example.test', 'partially_refunded');
  assert.equal(await hasActivePaidOrder(client, 'bob@example.test'), true);
});

// ── 付費帳號建立超過免費額度的日曆 ──────────────────────────────────────

test('付過錢的帳號，免費額度用完後仍可註冊與打包新日曆', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');

  const quota = await paidQuota(client, ACCOUNT);
  assert.equal(quota.exempt, true);
  assert.equal(await registerSubmission(client, ACCOUNT, CODE(2), quota), true);
  const result = await finalizeSubmission(client, ACCOUNT, giftBody(CODE(2)), SECRET, quota);
  assert.deepEqual(result, { status: 201, giftCode: CODE(2) });
});

test('沒付錢的帳號，免費額度用完後註冊就回 quota-exceeded（重現 2026-12-07 的打包失敗）', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));
  assert.equal(await registerSubmission(client, ACCOUNT, CODE(2), { baseLimit: 1, exempt: false }), 'quota-exceeded');
});

test('退款後額度回到用完狀態：註冊再次被擋', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));
  await seedOrder(client, 'order-1', ACCOUNT, 'refunded');
  const quota = await paidQuota(client, ACCOUNT);
  assert.equal(quota.exempt, false);
  assert.equal(await registerSubmission(client, ACCOUNT, CODE(2), quota), 'quota-exceeded');
});

// ── readQuota ───────────────────────────────────────────────────────────

test('readQuota 對已付款帳號回報無上限；退款後回到剩 0', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');
  assert.deepEqual(await readQuota(client, ACCOUNT), { limit: null, used: 1, bonus: 0, remaining: null, isAdmin: false, exempt: false });

  const { client: client2 } = await freshDb(t);
  await seedCalendar(client2, CODE(1));
  await seedOrder(client2, 'order-1', ACCOUNT, 'refunded');
  assert.deepEqual(await readQuota(client2, ACCOUNT), { limit: 1, used: 1, bonus: 0, remaining: 0, isAdmin: false, exempt: false });
});

// ── 前端錯誤分類 ────────────────────────────────────────────────────────

test('quota-exceeded 是自己的錯誤種類，不再掉進萬用的 other', () => {
  assert.equal(submissionErrorKind(402, 'quota-exceeded'), 'quota');
  assert.equal(submissionErrorKind(401, 'unauthenticated'), 'login');
  assert.equal(submissionErrorKind(500, 'boom'), 'connection');
  assert.equal(submissionErrorKind(503, 'media-not-ready'), 'media');
  assert.equal(submissionErrorKind(400, 'something-else'), 'other');
});
