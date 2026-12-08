import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import {
  POLAR_PRICES,
  bindUnlockForCalendar,
  checkoutPayload,
  classifyRefund,
  createCheckout,
  handlePolarEvent,
  hashIp,
  isUnlockEnabled,
  normalizePolarCurrency,
  paidUnlockCount,
  preTaxAmount,
  readPolarConfig,
  visitorIp,
} from '../src/lib/polar-store.ts';
import { verifyPolarSignature } from '../src/lib/polar-signature.ts';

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
      // Polar 2026-10 的 order 金額一律是最小單位：小計 NT$88 = 8800，
      // 不含稅時總額等於小計。舊測試寫 amount: 88 是錯的單位，真實
      // webhook 送來的是 8800。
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

function refundedEvent(overrides = {}) {
  return {
    type: 'order.refunded',
    data: {
      id: 'order-0001',
      checkout_id: 'checkout-0001',
      product_id: 'prod_test_123',
      subtotal_amount: 8800,
      tax_amount: 0,
      total_amount: 8800,
      amount: 8800,
      refunded_amount: 8800,
      currency: 'TWD',
      organization: { id: 'org_test_456' },
      customer: { external_id: ACCOUNT },
      ...overrides,
    },
  };
}

async function seedCheckout(db, id = 'checkout-0001', email = ACCOUNT) {
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status) VALUES ($1,$2,'prod_test_123','TWD',8800,'created')",
    [id, email],
  );
}

// ── 設定 ────────────────────────────────────────────────────────────────────

test('sandbox 與 production 的金鑰完全分開，缺 sandbox 金鑰時不會退回正式金鑰', () => {
  const missing = readPolarConfig({ POLAR_MODE: 'sandbox', POLAR_PRODUCTION_ACCESS_TOKEN: 'x', POLAR_PRODUCTION_PRODUCT_ID: 'y' });
  assert.ok('error' in missing, '不該拿正式金鑰去跑 sandbox');

  const sandbox = readPolarConfig({ POLAR_MODE: 'sandbox', POLAR_SANDBOX_ACCESS_TOKEN: 'a', POLAR_SANDBOX_PRODUCT_ID: 'b' });
  assert.ok('error' in sandbox === false);
  assert.equal(sandbox.productId, 'b');
  assert.equal(sandbox.organizationId, null);

  const prod = readPolarConfig({
    POLAR_MODE: 'production',
    POLAR_PRODUCTION_ACCESS_TOKEN: 'a',
    POLAR_PRODUCTION_PRODUCT_ID: 'b',
    POLAR_PRODUCTION_ORGANIZATION_ID: 'org-1',
  });
  assert.equal(prod.organizationId, 'org-1');
});

test('POLAR_MODE 不合法時直接視為設定錯誤', () => {
  const result = readPolarConfig({ POLAR_MODE: 'staging', POLAR_SANDBOX_ACCESS_TOKEN: 'a', POLAR_SANDBOX_PRODUCT_ID: 'b' });
  assert.ok('error' in result);
});

test('訪客 IP 取 x-forwarded-for 第一段，退回 x-real-ip，都沒有回 null', () => {
  assert.equal(visitorIp(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' })), '203.0.113.9');
  assert.equal(visitorIp(new Headers({ 'x-real-ip': '198.51.100.7' })), '198.51.100.7');
  assert.equal(visitorIp(new Headers()), null);
});

test('IP 只存雜湊，不存原始值', () => {
  const hashed = hashIp('203.0.113.9');
  assert.match(hashed, /^[0-9a-f]{64}$/);
  assert.ok(!hashed.includes('203.0.113'));
});

// ── Checkout ────────────────────────────────────────────────────────────────

test('建立 checkout 時帶上訪客 IP 與帳號，且只寫 polar_checkouts（不預寫 order）', async t => {
  const { db, client } = await freshDb(t);
  let capturedBody = null;
  let capturedUrl = null;
  const fakeFetch = async (url, init) => {
    capturedUrl = url;
    capturedBody = JSON.parse(init.body);
    return Response.json({ id: 'checkout-abc', url: 'https://sandbox.polar.sh/c/abc', amount: 8800, currency: 'TWD' });
  };

  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: hashIp('203.0.113.9'), customerIp: '203.0.113.9', appUrl: 'https://preview.test' },
    fakeFetch,
  );

  assert.equal(result.ok, true);
  assert.equal(capturedUrl, 'https://sandbox-api.polar.sh/v1/checkouts/');
  assert.equal(capturedBody.customer_ip_address, '203.0.113.9');
  assert.equal(capturedBody.external_customer_id, ACCOUNT);
  assert.equal(capturedBody.metadata.account_email, ACCOUNT);
  assert.deepEqual(capturedBody.products, ['prod_test_123']);

  const orders = await db.query('SELECT * FROM digixmas.polar_orders');
  assert.equal(orders.rows.length, 0, 'order 只能由 webhook 建立');
  const checkouts = await db.query('SELECT * FROM digixmas.polar_checkouts');
  assert.equal(checkouts.rows.length, 1);
  assert.equal(checkouts.rows[0].currency, 'TWD');
  assert.equal(checkouts.rows[0].amount, 8800);
});

test('幣別驗證：只收 twd／usd（大小寫不限），其他一律不收', () => {
  assert.equal(normalizePolarCurrency('twd'), 'twd');
  assert.equal(normalizePolarCurrency('TWD'), 'twd');
  assert.equal(normalizePolarCurrency('usd'), 'usd');
  assert.equal(normalizePolarCurrency('USD'), 'usd');
  assert.equal(normalizePolarCurrency('eur'), null);
  assert.equal(normalizePolarCurrency(''), null);
  assert.equal(normalizePolarCurrency(88), null);
  assert.equal(normalizePolarCurrency(undefined), null);
});

test('有指定幣別時結帳 payload 明確帶 currency，Polar 就用那個幣別的目錄價', async t => {
  const { client } = await freshDb(t);
  let capturedBody = null;
  const fakeFetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return Response.json({ id: 'checkout-abc', url: 'https://sandbox.polar.sh/c/abc', amount: 8800, currency: 'TWD' });
  };
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: '203.0.113.9', appUrl: 'https://preview.test', currency: 'twd' },
    fakeFetch,
  );
  assert.equal(result.ok, true);
  assert.equal(capturedBody.currency, 'twd');
  // 訪客 IP 還是有送：幣別明確時 IP 只影響稅金，不再決定幣別。
  assert.equal(capturedBody.customer_ip_address, '203.0.113.9');
});

test('沒指定幣別時結帳 payload 不帶 currency，沿用舊行為由 Polar 依 IP 決定', async t => {
  const { client } = await freshDb(t);
  let capturedBody = null;
  const fakeFetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return Response.json({ id: 'checkout-abc', url: 'https://sandbox.polar.sh/c/abc', amount: 299, currency: 'USD' });
  };
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: '203.0.113.9', appUrl: 'https://preview.test' },
    fakeFetch,
  );
  assert.equal(result.ok, true);
  assert.equal('currency' in capturedBody, false);
  // checkoutPayload 本身也一樣：不傳 currency 就不出現這個 key。
  assert.equal('currency' in checkoutPayload({
    productId: 'prod_test_123', accountEmail: ACCOUNT, ipHash: null, customerIp: null,
    successUrl: 'https://preview.test/payment/return', returnUrl: 'https://preview.test/studio',
  }), false);
});

test('Polar 上游失敗時不留下 checkout 紀錄，讓使用者能重試', async t => {
  const { db, client } = await freshDb(t);
  const failing = async () => new Response('nope', { status: 500 });
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: null, appUrl: 'https://preview.test' },
    failing,
  );
  assert.equal(result.ok, false);
  const rows = await db.query('SELECT * FROM digixmas.polar_checkouts');
  assert.equal(rows.rows.length, 0);
});

test('Polar 上游拒絕時把狀態碼帶回來，線上才查得到是金鑰、scope、商品還是格式問題', async t => {
  const { client } = await freshDb(t);
  const denied = async () => new Response('forbidden', { status: 403 });
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: null, appUrl: 'https://preview.test' },
    denied,
  );
  assert.deepEqual(result, { ok: false, reason: 'upstream', status: 403 });
});

test('沒有訪客 IP 時 metadata 不送空字串 ip_hash（Polar 規定字串值至少 1 字元，否則整單 422）', async t => {
  const { client } = await freshDb(t);
  let capturedBody = null;
  const fakeFetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return Response.json({ id: 'checkout-abc', url: 'https://sandbox.polar.sh/c/abc', amount: 8800, currency: 'TWD' });
  };
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: null, appUrl: 'https://preview.test' },
    fakeFetch,
  );
  assert.equal(result.ok, true);
  assert.equal('ip_hash' in capturedBody.metadata, false);
  assert.equal(capturedBody.metadata.account_email, ACCOUNT);
});

test('Polar 建好 checkout 但寫不進資料庫時回 record，不假裝是 Polar 失敗', async t => {
  const { client } = await freshDb(t);
  const breakingDb = {
    query: async (text, values = []) => {
      if (String(text).includes('INSERT INTO digixmas.polar_checkouts')) throw new Error('insert boom');
      return client.query(text, values);
    },
  };
  const fakeFetch = async () => Response.json({ id: 'checkout-abc', url: 'https://sandbox.polar.sh/c/abc', amount: 8800, currency: 'TWD' });
  const result = await createCheckout(
    breakingDb,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: null, appUrl: 'https://preview.test' },
    fakeFetch,
  );
  assert.deepEqual(result, { ok: false, reason: 'record', detail: 'insert-failed' });
});

test('網路中斷時回傳可重試，不會拋錯', async t => {
  const { client } = await freshDb(t);
  const offline = async () => {
    throw new Error('ECONNRESET');
  };
  const result = await createCheckout(
    client,
    CONFIG,
    { accountEmail: ACCOUNT, ipHash: null, customerIp: null, appUrl: 'https://preview.test' },
    offline,
  );
  assert.deepEqual(result, { ok: false, reason: 'upstream', detail: 'network' });
});

// ── Webhook 簽章 ────────────────────────────────────────────────────────────

function sign(body, id, timestamp) {
  const value = createHmac('sha256', Buffer.from(SECRET.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');
  return { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${value}` };
}

test('正確簽章的 webhook 會通過，改一個字就失敗', () => {
  const body = JSON.stringify({ type: 'order.paid' });
  const now = new Date('2026-12-07T00:00:00Z');
  const headers = new Headers(sign(body, 'msg_1', now.getTime() / 1000));
  assert.deepEqual(verifyPolarSignature(body, headers, SECRET, now), { ok: true });
  assert.equal(verifyPolarSignature(body + ' ', headers, SECRET, now).ok, false);
  assert.equal(verifyPolarSignature(JSON.stringify({ type: 'order.refunded' }), headers, SECRET, now).ok, false);
});

test('超過容許時間的舊請求視為重放', () => {
  const body = '{}';
  const old = new Date('2026-12-07T00:00:00Z');
  const headers = new Headers(sign(body, 'msg_1', old.getTime() / 1000));
  const later = new Date('2026-12-07T00:10:00Z');
  assert.deepEqual(verifyPolarSignature(body, headers, SECRET, later), { ok: false, reason: 'stale-timestamp' });
});

test('缺標頭時回 missing-headers，不會當成通過', () => {
  const result = verifyPolarSignature('{}', new Headers(), SECRET);
  assert.deepEqual(result, { ok: false, reason: 'missing-headers' });
});

test('支援多個 v1 簽章（金鑰輪替期間）', () => {
  const body = '{}';
  const now = new Date('2026-12-07T00:00:00Z');
  const good = sign(body, 'msg_1', now.getTime() / 1000)['webhook-signature'];
  const headers = new Headers({
    'webhook-id': 'msg_1',
    'webhook-timestamp': String(now.getTime() / 1000),
    'webhook-signature': `v1,AAAA ${good}`,
  });
  assert.deepEqual(verifyPolarSignature(body, headers, SECRET, now), { ok: true });
});

// ── 解鎖 ────────────────────────────────────────────────────────────────────
// 規則（2026-12-07 起）：付款當下「不」綁任何日曆。只有在打包成功時、
// 且這份日曆真的動用到付費額度（超出免費／親友額度）時，才會綁上訂單；
// 一筆訂單可以綁多份日曆。這裡的每個測試都照這個規則寫，不要退回
// 「付款時挑一份舊日曆綁起來」的舊行為，也不要退回「一筆訂單只綁一份」。

test('付款當下不會挑一份既有日曆綁訂單', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa'); // 付款前就存在的免費日曆
  await seedCalendar(db, 'giftcsbbbbbb');

  const outcome = await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');
  assert.equal(outcome.outcome, 'unlocked');
  assert.deepEqual(outcome.giftCodes, [], '付款不綁任何日曆');

  assert.equal(await paidUnlockCount(client, ACCOUNT), 0);
  const unlocks = await db.query('SELECT * FROM digixmas.calendar_unlocks');
  assert.equal(unlocks.rows.length, 0, '付款前就有的日曆不能被追溯綁定');
});

test('打包成功時，才把這份日曆綁到那筆已付款訂單', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcseeeeee'); // 付款前存在
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');

  // 付款後才建立、打包完成的日曆
  await seedCalendar(db, 'giftcsffffff');
  const bound = await bindUnlockForCalendar(client, ACCOUNT, 'giftcsffffff');
  assert.equal(bound, 'order-0001', '回傳綁上的訂單編號');

  const unlocks = await db.query('SELECT gift_code, order_id, enabled FROM digixmas.calendar_unlocks');
  assert.equal(unlocks.rows.length, 1);
  assert.equal(unlocks.rows[0].gift_code, 'giftcsffffff');
  assert.equal(unlocks.rows[0].enabled, true);
  assert.equal(unlocks.rows[0].order_id, 'order-0001', '綁的是付款後才建的那份');
});

test('重送同一個 webhook 事件視為 duplicate，不會重複解鎖', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);

  const first = await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_same');
  assert.equal(first.outcome, 'unlocked');

  const second = await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_same');
  assert.equal(second.outcome, 'duplicate');

  const orders = await db.query('SELECT * FROM digixmas.polar_orders');
  assert.equal(orders.rows.length, 1);
});

test('同一筆 checkout 換了新事件 id 重送，不會產生第二筆 order', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);

  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');
  const again = await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_2');

  assert.equal(again.outcome, 'unlocked');
  assert.deepEqual(again.giftCodes, [], '重送不會多綁日曆');
  const orders = await db.query('SELECT * FROM digixmas.polar_orders');
  assert.equal(orders.rows.length, 1);
});

test('金額不符（多收或少收）一律拒收，不解鎖', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcseeeeee');

  const overpaid = await handlePolarEvent(client, CONFIG, paidEvent({ subtotal_amount: 88800, total_amount: 88800, amount: 88800 }), 'evt_x');
  assert.equal(overpaid.outcome, 'rejected');
  assert.match(overpaid.reason, /unexpected-amount/);

  const underpaid = await handlePolarEvent(client, CONFIG, paidEvent({ subtotal_amount: 8700, total_amount: 8700, amount: 8700 }), 'evt_y');
  assert.equal(underpaid.outcome, 'rejected');
});

test('美金訂單接受 USD 2.99（299 tick）', async t => {
  const { db, client } = await freshDb(t);
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount) VALUES ('checkout-usd',$1,'prod_test_123','USD',299)",
    [ACCOUNT],
  );
  await seedCalendar(db, 'giftcsffffff');
  const outcome = await handlePolarEvent(
    client,
    CONFIG,
    paidEvent({ checkout_id: 'checkout-usd', subtotal_amount: 299, tax_amount: 0, total_amount: 299, amount: 299, currency: 'USD' }),
    'evt_usd',
  );
  assert.equal(outcome.outcome, 'unlocked');
  assert.equal(POLAR_PRICES.USD.amount, 299);
  assert.equal(POLAR_PRICES.TWD.amount, 8800, 'TWD 也要是最小單位：NT$88 = 8800');
});

// ── 含稅 ────────────────────────────────────────────────────────────────────
// 2026-12-08 真實訂單 4bc21f1e：小計 NT$88、紐約稅 NT$7.81、總額 NT$95.81。
// 舊程式拿總額 9581 去比 88，直接 400 拒收，6 次重送全滅，額度沒刷新。

test('含稅總額的 order.paid 接受：小計 NT$88、稅 NT$7.81、總額 NT$95.81', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);

  const taxed = {
    id: 'order-4bc21f1e',
    subtotal_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
  };
  const outcome = await handlePolarEvent(client, CONFIG, paidEvent(taxed), 'evt_taxed');
  assert.equal(outcome.outcome, 'unlocked');
  const orders = await db.query('SELECT amount, currency, status FROM digixmas.polar_orders');
  assert.equal(orders.rows.length, 1);
  assert.equal(Number(orders.rows[0].amount), 9581, '記錄的是實際收到的總額（含稅）');
  assert.equal(String(orders.rows[0].currency).toUpperCase(), 'TWD');
  assert.equal(orders.rows[0].status, 'paid');

  // Polar 後台重送同一筆 order.paid（修好後認回這筆已付款訂單的做法）：
  // 新事件 id、不會產生第二筆 order，額度照樣認得到。
  const resend = await handlePolarEvent(client, CONFIG, paidEvent(taxed), 'evt_taxed_resend');
  assert.equal(resend.outcome, 'unlocked');
  const again = await db.query('SELECT count(*)::int AS n FROM digixmas.polar_orders');
  assert.equal(again.rows[0].n, 1);
});

test('美金訂單含稅也接受：小計 US$2.99、稅 US$0.26、總額 US$3.25', async t => {
  const { db, client } = await freshDb(t);
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount) VALUES ('checkout-usd-tax',$1,'prod_test_123','USD',299)",
    [ACCOUNT],
  );
  const outcome = await handlePolarEvent(
    client,
    CONFIG,
    paidEvent({ checkout_id: 'checkout-usd-tax', subtotal_amount: 299, tax_amount: 26, total_amount: 325, amount: 325, currency: 'USD' }),
    'evt_usd_tax',
  );
  assert.equal(outcome.outcome, 'unlocked');
});

test('沒有 subtotal_amount 時用總額減稅金比對', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  const outcome = await handlePolarEvent(
    client,
    CONFIG,
    paidEvent({ subtotal_amount: undefined, tax_amount: 781, total_amount: 9581, amount: 9581 }),
    'evt_no_subtotal',
  );
  assert.equal(outcome.outcome, 'unlocked');
});

test('preTaxAmount：優先小計，沒有時用總額減稅，都沒有時用總額', () => {
  assert.equal(preTaxAmount({ subtotal_amount: 8800, tax_amount: 781, total_amount: 9581 }), 8800);
  assert.equal(preTaxAmount({ total_amount: 9581, tax_amount: 781 }), 8800);
  assert.equal(preTaxAmount({ total_amount: 8800 }), 8800);
  assert.equal(preTaxAmount({ amount: 299 }), 299);
  assert.equal(preTaxAmount({}), null);
});

test('商品 ID 不符或組織不符一律拒收', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsgggggg');

  const wrongProduct = await handlePolarEvent(client, CONFIG, paidEvent({ product_id: 'prod_other' }), 'evt_p');
  assert.equal(wrongProduct.outcome, 'rejected');

  const wrongOrg = await handlePolarEvent(client, CONFIG, paidEvent({ organization: { id: 'org_someone_else' } }), 'evt_o');
  assert.equal(wrongOrg.outcome, 'rejected');

  assert.equal(await paidUnlockCount(client, ACCOUNT), 0);
});

test('沒有本地 checkout 紀錄的訂單不會被當成已付款', async t => {
  const { client } = await freshDb(t);
  const outcome = await handlePolarEvent(client, CONFIG, paidEvent({ checkout_id: 'checkout-ghost', customer: null, metadata: null }), 'evt_g');
  assert.equal(outcome.outcome, 'rejected');
  assert.equal(outcome.reason, 'unknown-account');
});

test('不支援的事件類型一律 ignored', async t => {
  const { client } = await freshDb(t);
  const outcome = await handlePolarEvent(client, CONFIG, { type: 'checkout.created', data: { id: 'x' } }, 'evt_i');
  assert.equal(outcome.outcome, 'ignored');
});

// ── 退款 ────────────────────────────────────────────────────────────────────

test('全額退款停用該筆 order 解鎖的日曆，不刪任何列', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsgggggg'); // 免費額度做的，先佔掉免費名額
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_paid');
  await seedCalendar(db, 'giftcshhhhhh'); // 付款後才建立、超出免費額度
  assert.equal(await bindUnlockForCalendar(client, ACCOUNT, 'giftcshhhhhh'), 'order-0001');
  assert.equal(await paidUnlockCount(client, ACCOUNT), 1);

  const refund = await handlePolarEvent(client, CONFIG, refundedEvent(), 'evt_refund');
  assert.deepEqual(refund, { outcome: 'recorded', orderId: 'order-0001', status: 'refunded' });

  assert.equal(await paidUnlockCount(client, ACCOUNT), 0);
  const unlocks = await db.query('SELECT gift_code, enabled, disabled_reason FROM digixmas.calendar_unlocks ORDER BY gift_code');
  assert.equal(unlocks.rows.length, 1, '列不能刪，只改狀態');
  assert.equal(unlocks.rows[0].enabled, false);
  assert.equal(unlocks.rows[0].disabled_reason, 'refunded');
});

test('部分退款只記錄、不停用、不標成已處理', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsiiiiii'); // 免費額度做的，先佔掉免費名額
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_paid');
  await seedCalendar(db, 'giftcsjjjjjj'); // 付款後才建立、超出免費額度
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsjjjjjj');

  const partial = await handlePolarEvent(client, CONFIG, refundedEvent({ refunded_amount: 3000 }), 'evt_partial');
  assert.deepEqual(partial, { outcome: 'recorded', orderId: 'order-0001', status: 'partially_refunded' });

  // 沒有停用，額度照算
  assert.equal(await paidUnlockCount(client, ACCOUNT), 1);
  const unlock = await db.query('SELECT enabled FROM digixmas.calendar_unlocks WHERE gift_code=$1', ['giftcsjjjjjj']);
  assert.equal(unlock.rows[0].enabled, true);

  // 狀態記錄下來了，但流程還沒被當成「處理完」
  const order = await db.query('SELECT status FROM digixmas.polar_orders WHERE id=$1', ['order-0001']);
  assert.equal(order.rows[0].status, 'partially_refunded');
  const checkout = await db.query('SELECT status FROM digixmas.polar_checkouts WHERE id=$1', ['checkout-0001']);
  assert.equal(checkout.rows[0].status, 'partially_refunded');
});

test('refunded_amount 缺漏時判定為部分退款，不會誤停用', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsiiiiii'); // 免費額度做的，先佔掉免費名額
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_paid');
  await seedCalendar(db, 'giftcskkkkkk'); // 付款後才建立、超出免費額度
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcskkkkkk');

  const ambiguous = await handlePolarEvent(client, CONFIG, refundedEvent({ refunded_amount: undefined }), 'evt_amb');
  assert.deepEqual(ambiguous, { outcome: 'recorded', orderId: 'order-0001', status: 'partially_refunded' });
  assert.equal(await paidUnlockCount(client, ACCOUNT), 1, '判不出種類時不停用');
});

test('退款後又收到 paid 事件，不會重新解鎖', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsiiiiii'); // 免費額度做的，先佔掉免費名額
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');
  await seedCalendar(db, 'giftcsmmmmmm'); // 付款後才建立、超出免費額度
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsmmmmmm');
  await handlePolarEvent(client, CONFIG, refundedEvent(), 'evt_2');

  const replay = await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_3');
  assert.deepEqual(replay, { outcome: 'recorded', orderId: 'order-0001', status: 'already-refunded' });
  assert.equal(await paidUnlockCount(client, ACCOUNT), 0);
});

test('免費與親友贈送的日曆（沒有 order）完全不受退款影響', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsnnnnnn'); // 免費額度送出，從未被解鎖
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');
  await seedCalendar(db, 'giftcspppppp'); // 付款後才建立、超出免費額度，會被綁

  await bindUnlockForCalendar(client, ACCOUNT, 'giftcspppppp');
  await handlePolarEvent(client, CONFIG, refundedEvent(), 'evt_2');

  const rows = await db.query('SELECT gift_code, enabled FROM digixmas.calendar_unlocks ORDER BY gift_code');
  assert.equal(rows.rows.length, 1, '只有付費那份進 calendar_unlocks');
  assert.equal(rows.rows[0].gift_code, 'giftcspppppp');
  assert.equal(rows.rows[0].enabled, false);

  // 免費那份沒有列，所以退款不影響它 —— 收禮頁的 isUnlockDisabled 會回 false。
  assert.equal(await isUnlockEnabled(client, 'giftcsnnnnnn'), null);
});

test('已停用的日曆會被 isUnlockDisabled 擋下；沒被綁的日曆照常可用', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa'); // 免費額度做的，先佔掉免費名額
  await seedCalendar(db, 'giftcsrrrrrr'); // 付款前就存在、從未打包綁定
  await handlePolarEvent(client, CONFIG, paidEvent(), 'evt_1');
  await seedCalendar(db, 'giftcsqqqqqq'); // 付款後才建立、超出免費額度
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsqqqqqq');
  await handlePolarEvent(client, CONFIG, refundedEvent(), 'evt_2');

  const isEnabled = async code => {
    const rows = await client.query('SELECT enabled FROM digixmas.calendar_unlocks WHERE gift_code=$1', [code]);
    return rows.length ? rows[0].enabled !== true : false;
  };
  assert.equal(await isEnabled('giftcsqqqqqq'), true, '退款那份視為停用');
  assert.equal(await isEnabled('giftcsrrrrrr'), false, '沒被綁的照常可用');
});

test('classifyRefund 以 Polar status 為主，缺漏時才用同稅基金額備援', () => {
  const taxed = {
    net_amount: 8800,
    subtotal_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    refunded_amount: 8800,
    refunded_tax_amount: 781,
  };
  assert.equal(classifyRefund({ ...taxed, status: 'refunded' }).status, 'refunded');
  assert.equal(
    classifyRefund({ ...taxed, status: 'partially_refunded' }).status,
    'partially_refunded',
    'status 說部分退款時，金額看起來像全額也不能停用',
  );
  assert.equal(classifyRefund(taxed).status, 'refunded', '未稅 refunded 跟 net 比');
  assert.equal(
    classifyRefund({ total_amount: 9581, refunded_amount: 8800, refunded_tax_amount: 781 }).status,
    'refunded',
    '含稅比較必須加回 refunded tax',
  );
  assert.equal(
    classifyRefund({ net_amount: 8800, total_amount: 9581, refunded_amount: 4400, refunded_tax_amount: 391 }).status,
    'partially_refunded',
  );
  assert.equal(classifyRefund({ net_amount: 8800, total_amount: 9581 }).status, 'partially_refunded');
});

test('真實含稅全額退款（net 8800、tax 781、total 9581）會停用付費日曆', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa');
  await handlePolarEvent(client, CONFIG, paidEvent({
    status: 'paid', net_amount: 8800, tax_amount: 781, total_amount: 9581, amount: 9581,
  }), 'evt_taxed_paid');
  await seedCalendar(db, 'giftcsbbbbbb');
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsbbbbbb');

  const refund = await handlePolarEvent(client, CONFIG, refundedEvent({
    status: 'refunded',
    net_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
    refunded_amount: 8800,
    refunded_tax_amount: 781,
  }), 'evt_taxed_refund');

  assert.deepEqual(refund, { outcome: 'recorded', orderId: 'order-0001', status: 'refunded' });
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), false);
  assert.equal(await paidUnlockCount(client, ACCOUNT), 0);
});

test('含稅部分退款只記錄不停用，多次部分退款累積到全額才停用', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa');
  await handlePolarEvent(client, CONFIG, paidEvent({
    status: 'paid', net_amount: 8800, tax_amount: 781, total_amount: 9581, amount: 9581,
  }), 'evt_taxed_paid');
  await seedCalendar(db, 'giftcsbbbbbb');
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsbbbbbb');

  const partial = await handlePolarEvent(client, CONFIG, refundedEvent({
    status: 'partially_refunded',
    net_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
    refunded_amount: 4400,
    refunded_tax_amount: 391,
  }), 'evt_taxed_partial');
  assert.equal(partial.status, 'partially_refunded');
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), true);

  const cumulativeFull = await handlePolarEvent(client, CONFIG, refundedEvent({
    status: 'refunded',
    net_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
    refunded_amount: 8800,
    refunded_tax_amount: 781,
  }), 'evt_taxed_cumulative_full');
  assert.equal(cumulativeFull.status, 'refunded');
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), false);
});

test('status 缺漏的含稅全額退款用同稅基備援判定並停用', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa');
  await handlePolarEvent(client, CONFIG, paidEvent({
    net_amount: 8800, tax_amount: 781, total_amount: 9581, amount: 9581,
  }), 'evt_paid');
  await seedCalendar(db, 'giftcsbbbbbb');
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsbbbbbb');

  const refund = await handlePolarEvent(client, CONFIG, refundedEvent({
    status: undefined,
    net_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
    refunded_amount: 8800,
    refunded_tax_amount: 781,
  }), 'evt_refund_no_status');

  assert.equal(refund.status, 'refunded');
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), false);
});

test('本地誤判 partial 的同一全額退款事件重送後可重新分類並停用', async t => {
  const { db, client } = await freshDb(t);
  await seedCheckout(db);
  await seedCalendar(db, 'giftcsaaaaaa');
  await handlePolarEvent(client, CONFIG, paidEvent({
    status: 'paid', net_amount: 8800, tax_amount: 781, total_amount: 9581, amount: 9581,
  }), 'evt_paid');
  await seedCalendar(db, 'giftcsbbbbbb');
  await bindUnlockForCalendar(client, ACCOUNT, 'giftcsbbbbbb');

  // 模擬舊版已處理同一事件、但誤判成 partially_refunded 的既有資料狀態。
  await db.query(
    "UPDATE digixmas.polar_orders SET status='partially_refunded', last_event_id='evt_existing_refund' WHERE id='order-0001'",
  );
  await db.query("UPDATE digixmas.polar_checkouts SET status='partially_refunded' WHERE id='checkout-0001'");
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), true);

  const event = refundedEvent({
    status: 'refunded',
    net_amount: 8800,
    tax_amount: 781,
    total_amount: 9581,
    amount: 9581,
    refunded_amount: 8800,
    refunded_tax_amount: 781,
  });
  const redelivered = await handlePolarEvent(client, CONFIG, event, 'evt_existing_refund');
  assert.deepEqual(redelivered, { outcome: 'recorded', orderId: 'order-0001', status: 'refunded' });
  assert.equal(await isUnlockEnabled(client, 'giftcsbbbbbb'), false);

  const duplicate = await handlePolarEvent(client, CONFIG, event, 'evt_existing_refund');
  assert.deepEqual(duplicate, { outcome: 'duplicate', orderId: 'order-0001' });
});
