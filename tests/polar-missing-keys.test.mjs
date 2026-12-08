import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import {
  POLAR_ORGANIZATION_ID,
  handlePolarEvent,
  readPolarConfig,
} from '../src/lib/polar-store.ts';
import { POST as checkoutPOST } from '../src/app/api/payment/checkout/route.ts';
import { POST as webhookPOST } from '../src/app/api/webhook/polar/route.ts';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  return { db, client: { query: async (text, values = []) => (await db.query(text, values)).rows } };
}

/** @type {import('../src/lib/polar-store.ts').PolarConfig} */
const CONFIG = {
  mode: 'sandbox',
  accessToken: 'polar_oat_test_only',
  productId: 'prod_test_123',
  organizationId: 'org_test_456',
};
const SECRET = 'whsec_' + Buffer.from('test-webhook-secret-bytes').toString('base64');
const ACCOUNT = 'jolene@example.test';

const POLAR_KEYS = [
  'BILLING_ENABLED',
  'POLAR_MODE',
  'POLAR_SANDBOX_ACCESS_TOKEN',
  'POLAR_SANDBOX_PRODUCT_ID',
  'POLAR_SANDBOX_ORGANIZATION_ID',
  'POLAR_PRODUCTION_ACCESS_TOKEN',
  'POLAR_PRODUCTION_PRODUCT_ID',
  'POLAR_PRODUCTION_ORGANIZATION_ID',
  'POLAR_ACCESS_TOKEN',
  'POLAR_PRODUCT_ID',
  'POLAR_ORGANIZATION_ID',
  'POLAR_WEBHOOK_SECRET',
  'DATABASE_URL',
];

function snapshotEnv() {
  return Object.fromEntries(POLAR_KEYS.map(k => [k, process.env[k]]));
}

function restoreEnv(snapshot) {
  for (const k of POLAR_KEYS) {
    if (snapshot[k] === undefined) delete process.env[k];
    else process.env[k] = snapshot[k];
  }
}

function clearPolarEnv() {
  for (const k of POLAR_KEYS) delete process.env[k];
}

function sign(body, id, timestamp) {
  const value = createHmac('sha256', Buffer.from(SECRET.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');
  return { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${value}` };
}

async function seedCheckout(db, id = 'checkout-0001', email = ACCOUNT) {
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status) VALUES ($1,$2,'prod_test_123','TWD',8800,'created')",
    [id, email],
  );
}

async function seedCalendar(db, giftCode, email = ACCOUNT) {
  await db.query(
    "INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_email, completed_at) VALUES ($1,$2,'r@example.test',now())",
    [giftCode, email],
  );
}

function paidEvent(overrides = {}) {
  return {
    type: 'order.paid',
    data: {
      id: 'order-0001',
      checkout_id: 'checkout-0001',
      product_id: 'prod_test_123',
      // 金額一律是最小單位：NT$88 = 8800（見 polar-store.test.mjs 的註解）。
      subtotal_amount: 8800,
      tax_amount: 0,
      total_amount: 8800,
      amount: 8800,
      currency: 'TWD',
      organization: { id: 'org_test_456' },
      customer: { external_id: ACCOUNT },
      ...overrides,
    },
  };
}

// ── BILLING_ENABLED 總開關 ────────────────────────────────────────────────

test('BILLING_ENABLED 不是 true 時 checkout 回 404，即使金鑰齊全也不開放', async () => {
  const snapshot = snapshotEnv();
  try {
    for (const value of [undefined, 'false', 'TRUE', '1']) {
      clearPolarEnv();
      if (value !== undefined) process.env.BILLING_ENABLED = value;
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
      process.env.POLAR_SANDBOX_ACCESS_TOKEN = 'polar_oat_test_only';
      process.env.POLAR_SANDBOX_PRODUCT_ID = 'prod_test_123';
      const response = await checkoutPOST(new Request('http://localhost/api/payment/checkout', { method: 'POST' }));
      assert.equal(response.status, 404, `BILLING_ENABLED=${String(value)} 應關閉 checkout`);
      assert.deepEqual(await response.json(), { error: 'not-found' });
    }
  } finally {
    restoreEnv(snapshot);
  }
});

// ── 沒金鑰時回 503，不爆掉 ──────────────────────────────────────────────────

test('金鑰全缺時 checkout 回 503 payment-unavailable，不會去碰 auth 或 Polar', async () => {
  const snapshot = snapshotEnv();
  clearPolarEnv();
  process.env.BILLING_ENABLED = 'true';
  // 讓它走到設定檢查：DB 被視為已設定，但沒有任何 Polar 變數。
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
  try {
    const response = await checkoutPOST(new Request('http://localhost/api/payment/checkout', { method: 'POST' }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'payment-unavailable' });
  } finally {
    restoreEnv(snapshot);
  }
});

test('結帳送了不認識的幣別時回 400 invalid-currency，不會走到 auth 或 Polar', async () => {
  const snapshot = snapshotEnv();
  clearPolarEnv();
  process.env.BILLING_ENABLED = 'true';
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
  process.env.POLAR_SANDBOX_ACCESS_TOKEN = 'polar_oat_test_only';
  process.env.POLAR_SANDBOX_PRODUCT_ID = 'prod_test_123';
  try {
    const response = await checkoutPOST(new Request('http://localhost/api/payment/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currency: 'eur' }),
    }));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'invalid-currency' });
  } finally {
    restoreEnv(snapshot);
  }
});

test('webhook secret 沒填時 webhook 回 503 webhook-unavailable', async () => {
  const snapshot = snapshotEnv();
  clearPolarEnv();
  try {
    const response = await webhookPOST(new Request('http://localhost/api/webhook/polar', { method: 'POST', body: '{}' }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'webhook-unavailable' });
  } finally {
    restoreEnv(snapshot);
  }
});

test('有簽章但 Polar 設定缺漏時 webhook 回 503，不會去碰資料庫', async () => {
  const snapshot = snapshotEnv();
  clearPolarEnv();
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
  process.env.POLAR_WEBHOOK_SECRET = SECRET;
  try {
    const body = JSON.stringify(paidEvent());
    const now = new Date();
    const response = await webhookPOST(
      new Request('http://localhost/api/webhook/polar', {
        method: 'POST',
        headers: sign(body, 'msg_1', now.getTime() / 1000),
        body,
      }),
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'webhook-unavailable' });
  } finally {
    restoreEnv(snapshot);
  }
});

// ── 不帶前綴的環境變數名稱也接受 ────────────────────────────────────────────

test('POLAR_ACCESS_TOKEN / POLAR_PRODUCT_ID 不帶前綴也能用，帶前綴的優先', () => {
  const plain = readPolarConfig({ POLAR_ACCESS_TOKEN: 'plain-token', POLAR_PRODUCT_ID: 'plain-prod' });
  assert.ok(!('error' in plain));
  assert.equal(plain.accessToken, 'plain-token');
  assert.equal(plain.productId, 'plain-prod');
  assert.equal(plain.mode, 'sandbox');

  const both = readPolarConfig({
    POLAR_ACCESS_TOKEN: 'plain-token',
    POLAR_PRODUCT_ID: 'plain-prod',
    POLAR_SANDBOX_ACCESS_TOKEN: 'prefixed-token',
    POLAR_SANDBOX_PRODUCT_ID: 'prefixed-prod',
  });
  assert.ok(!('error' in both));
  assert.equal(both.accessToken, 'prefixed-token');
  assert.equal(both.productId, 'prefixed-prod');
});

test('金鑰全缺時 readPolarConfig 明確指出缺 POLAR_SANDBOX_ACCESS_TOKEN', () => {
  const result = readPolarConfig({});
  assert.ok('error' in result);
  assert.deepEqual(result.missing, ['POLAR_SANDBOX_ACCESS_TOKEN', 'POLAR_SANDBOX_PRODUCT_ID']);
});

// ── 組織 ID 白名單 ──────────────────────────────────────────────────────────

test('Digi Xmas 組織 ID 常數就是 Jolene 的組織', () => {
  assert.equal(POLAR_ORGANIZATION_ID, 'e8b24b36-64cc-4e52-8f43-6f36b1b88dd4');
});

test('組織 ID 用 data.organization_id（平鋪）比對：不符就拒收', async t => {
  const { client } = await freshDb(t);
  const wrong = await handlePolarEvent(
    client,
    CONFIG,
    paidEvent({ organization: undefined, organization_id: 'org_someone_else' }),
    'evt_flat_wrong',
  );
  assert.equal(wrong.outcome, 'rejected');
  assert.equal(wrong.reason, 'organization-mismatch');
});

test('payload 完全沒帶組織 ID 也拒收，不能用「沒寫」繞過檢查', async t => {
  const { client } = await freshDb(t);
  const { organization, ...dataWithoutOrg } = paidEvent().data;
  void organization;
  const outcome = await handlePolarEvent(client, CONFIG, { type: 'order.paid', data: dataWithoutOrg }, 'evt_no_org');
  assert.equal(outcome.outcome, 'rejected');
  assert.equal(outcome.reason, 'organization-mismatch');
});

test('真實 Polar Raw payload 形狀（total_amount＋customer.organization_id）能正常解鎖', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsqqqqqq');

  const realShape = {
    type: 'order.paid',
    data: {
      id: 'order-0001',
      checkout_id: 'checkout-0001',
      product_id: 'prod_test_123',
      subtotal_amount: 8800,
      tax_amount: 0,
      total_amount: 8800,
      currency: 'twd',
      customer: { external_id: ACCOUNT, organization_id: 'org_test_456' },
      product: { id: 'prod_test_123', organization_id: 'org_test_456' },
      metadata: { account_email: ACCOUNT },
    },
  };
  const outcome = await handlePolarEvent(client, CONFIG, realShape, 'evt_real');
  assert.equal(outcome.outcome, 'unlocked');
  assert.deepEqual(outcome.giftCodes, [], '付款當下不綁日曆');
  // 金額與幣別確實照真實 payload 解析正確：訂單本身要被記成 TWD 8800（含稅總額），小計 8800。
  const orders = await db.query('SELECT amount, currency, status FROM digixmas.polar_orders');
  assert.equal(orders.rows.length, 1);
  assert.equal(Number(orders.rows[0].amount), 8800);
  assert.equal(String(orders.rows[0].currency).toUpperCase(), 'TWD');
  assert.equal(orders.rows[0].status, 'paid');
});
