import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { hasActivePaidOrder, bindUnlockForCalendar, isUnlockDisabled, disableUnlocksForOrder, handlePolarEvent } from '../src/lib/polar-store.ts';
import { readQuota, readNonPaidQuotaLimit, redeemPromoCode } from '../src/lib/promo-store.ts';
import { registerSubmission, finalizeSubmission, finalizeWithQuota } from '../src/lib/submission-store.ts';
import { issuePromo } from './fixtures/promo-db.mjs';
import { submissionErrorKind } from '../src/app/studio/unified-submission.ts';

const ALL = readdirSync(new URL('../db/migrations/', import.meta.url)).filter(f => f.endsWith('.sql')).sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL) await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  await db.query("INSERT INTO digixmas.account_profiles (email,name) VALUES ($1,'Jolene')", [ACCOUNT]);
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

// ── 退款後日曆真的打不開（端到端） ───────────────────────────────────────
// 這組測試刻意照真實順序走：先有舊日曆 → 付款 → 建立新日曆 → 打包綁單 →
// 全額退款 → 檢查每一份日曆的開關狀態。舊日曆不該被綁、新日曆才該被關。

test('付款不會回頭綁最舊的日曆；只有付款後建立並打包的那份才綁訂單', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));                       // 付款前就存在
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');       // 付款
  await seedCalendar(client, CODE(2));                       // 付款後建立
  await seedCalendar(client, CODE(3));                       // 付款後建立，但沒打包

  assert.equal(await bindUnlockForCalendar(client, ACCOUNT, CODE(2)), 'order-1');

  const rows = await client.query(
    "SELECT gift_code, order_id FROM digixmas.calendar_unlocks WHERE account_email=$1 ORDER BY gift_code", [ACCOUNT]);
  assert.deepEqual(rows.map(r => [r.gift_code, r.order_id]), [[CODE(2), 'order-1']], '只有打包的那份被綁');
});

test('全額退款後：綁過的那份日曆被停用，免費與親友日曆不受影響，資料不刪', async t => {
  const { client } = await freshDb(t);
  await seedCalendar(client, CODE(1));                       // 免費額度做的
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');
  await seedCalendar(client, CODE(2));                       // 付費額度做的
  await bindUnlockForCalendar(client, ACCOUNT, CODE(2));
  await seedCalendar(client, CODE(3), 'friend@example.test'); // 別人的親友日曆

  assert.equal(await isUnlockDisabled(client, CODE(2)), false, '退款前打得開');

  await client.query("UPDATE digixmas.polar_orders SET status='refunded' WHERE id='order-1'");
  await disableUnlocksForOrder(client, 'order-1');

  assert.equal(await isUnlockDisabled(client, CODE(2)), true, '退款後打不開');
  assert.equal(await isUnlockDisabled(client, CODE(1)), false, '免費日曆照樣可用');
  assert.equal(await isUnlockDisabled(client, CODE(3)), false, '親友日曆照樣可用');

  const gifts = await client.query("SELECT gift_code FROM digixmas.gifts WHERE gift_code=$1", [CODE(2)]);
  assert.equal(gifts.length, 1, '資料沒有被刪掉，只是被關起來');
});

test('真實退款 webhook：全額 → 關掉該日曆；部分退款 → 只記錄', async t => {
  const { client: db } = await freshDb(t);
  const config = { productId: 'prod_test_123', webhookSecret: 'whsec_test', accessToken: '', organizationId: 'org_test' };
  const seed = async client => {
    await client.query("INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status, created_at) VALUES ('checkout-1',$1,'prod_test_123','USD',2.99,'paid',now())", [ACCOUNT]);
    await client.query(
      "INSERT INTO digixmas.polar_orders (id, account_email, checkout_id, product_id, amount, currency, status, paid_at) VALUES ('order-1',$1,'checkout-1','prod_test_123',2.99,'USD','paid',now())", [ACCOUNT]);
    // 付款在打包之前（跟真流程一樣）：免費那份先佔額度，付費那份後打包。
    await client.query("INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_email, completed_at) VALUES ($1,$2,'r@example.test',now())", [CODE(1), ACCOUNT]);
    await client.query("INSERT INTO digixmas.gifts (gift_code, sender_email, recipient_email, completed_at) VALUES ($1,$2,'r@example.test',now())", [CODE(2), ACCOUNT]);
    await bindUnlockForCalendar(client, ACCOUNT, CODE(2));
  };
  const refund = (refundedAmount, total) => ({
    id: 'evt_r', type: 'order.refunded',
    data: { id: 'order-1', customer: { email: ACCOUNT, organization_id: 'org_test' }, product_id: 'prod_test_123',
      total_amount: total, refunded_amount: refundedAmount, currency: 'usd', checkout_id: 'checkout-1' },
  });

  await seed(db);
  await handlePolarEvent(db, config, refund(299, 299), 'evt_r1');
  assert.equal(await isUnlockDisabled(db, CODE(2)), true, '全額退款後打不開');

  const { client: db2 } = await freshDb(t);
  await seed(db2);
  await handlePolarEvent(db2, config, refund(100, 299), 'evt_r2');
  assert.equal(await isUnlockDisabled(db2, CODE(2)), false, '部分退款後仍打得開');
});

// ── 一筆訂單綁多份付費日曆，免費／親友額度內不綁 ─────────────────────────
// 這組測試照 Jolene 2026-12-07 的驗收寫：同一筆付款做兩份超出免費／
// 親友額度的日曆，全額退款後兩份都打不開；免費與親友的對照組還能開。
// 全部走真正的 finalize 交易（綁定在交易內），不是只測 bind 函式。

/** 付費帳號的打包規則：和 finalize route 的 callback 一樣。 */
const paidRule = (nonPaidLimit) => async () => ({ baseLimit: 1, exempt: true, paid: true, nonPaidLimit });
const freeRule = (baseLimit) => async () => ({ baseLimit, exempt: false });

async function sendPaid(client, code, nonPaidLimit) {
  assert.equal(await registerSubmission(client, ACCOUNT, code, { baseLimit: 1, exempt: true }), true, `${code} 應可註冊`);
  const result = await finalizeWithQuota(client, ACCOUNT, giftBody(code), SECRET, paidRule(nonPaidLimit));
  assert.equal(result.status, 201, `${code} 應打包成功`);
  return result;
}

async function sendFree(client, code, baseLimit) {
  assert.equal(await registerSubmission(client, ACCOUNT, code, { baseLimit, exempt: false }), true, `${code} 應可註冊`);
  const result = await finalizeWithQuota(client, ACCOUNT, giftBody(code), SECRET, freeRule(baseLimit));
  assert.equal(result.status, 201, `${code} 應打包成功`);
  return result;
}

async function unlockRows(client, email = ACCOUNT) {
  return client.query(
    'SELECT gift_code, order_id FROM digixmas.calendar_unlocks WHERE account_email=$1 ORDER BY gift_code', [email]);
}

test('readNonPaidQuotaLimit：付過錢的帳號也算得出免費／親友額度', async t => {
  const { client } = await freshDb(t);
  assert.equal(await readNonPaidQuotaLimit(client, ACCOUNT), 1, '沒領親友連結就是免費 1');
  const { tokens } = await issuePromo(client, { count: 1 });
  assert.equal((await redeemPromoCode(client, ACCOUNT, tokens[0], new Date())).outcome, 'claimed');
  assert.equal(await readNonPaidQuotaLimit(client, ACCOUNT), 3, '免費 1 + 親友 2 = 3');
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');
  assert.equal(await readNonPaidQuotaLimit(client, ACCOUNT), 3, '付過錢也不改變免費／親友額度');
});

test('同一筆訂單能綁多份付費日曆：兩份超出額度的都綁同一筆 order', async t => {
  const { client } = await freshDb(t);
  await sendFree(client, CODE(1), 1);                    // 免費額度
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');   // 付款
  await sendPaid(client, CODE(2), 1);                    // 超出免費額度
  await sendPaid(client, CODE(3), 1);                    // 同一筆訂單的第二份

  assert.deepEqual(
    (await unlockRows(client)).map(r => [r.gift_code, r.order_id]),
    [[CODE(2), 'order-1'], [CODE(3), 'order-1']],
    '兩份付費日曆都綁同一筆訂單',
  );
});

test('免費／親友額度內的日曆不綁，超出才綁', async t => {
  const { client } = await freshDb(t);
  const { tokens } = await issuePromo(client, { count: 1 });
  await redeemPromoCode(client, ACCOUNT, tokens[0], new Date());
  assert.equal(await readNonPaidQuotaLimit(client, ACCOUNT), 3);

  await sendFree(client, CODE(1), 3);                    // 免費額度
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');   // 付款
  await sendPaid(client, CODE(2), 3);                    // 親友額度，不綁
  await sendPaid(client, CODE(3), 3);                    // 親友額度，不綁
  await sendPaid(client, CODE(4), 3);                    // 超出免費／親友額度，綁

  assert.deepEqual(
    (await unlockRows(client)).map(r => [r.gift_code, r.order_id]),
    [[CODE(4), 'order-1']],
    '只有真正靠付費資格送出的那份被綁',
  );
});

test('打包失敗不留綁定：媒體沒好就整筆交易退回', async t => {
  const { client } = await freshDb(t);
  await sendFree(client, CODE(1), 1);                    // 免費額度用完
  await seedOrder(client, 'order-1', ACCOUNT, 'paid');   // 付款
  assert.equal(await registerSubmission(client, ACCOUNT, CODE(2), { baseLimit: 1, exempt: true }), true);

  const photoBody = giftBody(CODE(2));
  photoBody.gifts[0].content = { kind: 'photo', image: 'abcdefghijklmnop' }; // 沒上傳過的照片
  const result = await finalizeWithQuota(client, ACCOUNT, photoBody, SECRET, paidRule(1));
  assert.equal(result.status, 503, '媒體沒好就不能打包');
  assert.equal(result.error, 'media-not-ready');

  assert.equal((await client.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE lower(sender_email)=lower($1)', [ACCOUNT]))[0].n, 1, '失敗的日曆沒寫進去');
  assert.deepEqual(await unlockRows(client), [], '失敗的打包沒有綁定紀錄');
});

test('端到端：同一筆付款兩份付費日曆，全額退款後兩份都打不開，對照組還能開', async t => {
  const { client: db } = await freshDb(t);
  const config = { productId: 'prod_test_123', webhookSecret: 'whsec_test', accessToken: '', organizationId: 'org_test' };
  const { tokens } = await issuePromo(db, { count: 1 });
  await redeemPromoCode(db, ACCOUNT, tokens[0], new Date());

  await sendFree(db, CODE(1), 3);                        // 免費額度
  await db.query("INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status, created_at) VALUES ('checkout-1',$1,'prod_test_123','USD',299,'created',now())", [ACCOUNT]);
  const paid = await handlePolarEvent(db, config, {
    type: 'order.paid',
    data: { id: 'order-1', checkout_id: 'checkout-1', product_id: 'prod_test_123', total_amount: 299, currency: 'USD',
      customer: { email: ACCOUNT, organization_id: 'org_test' } },
  }, 'evt_paid');
  assert.equal(paid.outcome, 'unlocked', 'webhook 付款應成立');

  await sendPaid(db, CODE(2), 3);                        // 親友額度，不綁
  await sendPaid(db, CODE(3), 3);                        // 親友額度，不綁
  await sendPaid(db, CODE(4), 3);                        // 付費額度，綁
  await sendPaid(db, CODE(5), 3);                        // 付費額度，綁同一筆
  assert.deepEqual(
    (await unlockRows(db)).map(r => [r.gift_code, r.order_id]),
    [[CODE(4), 'order-1'], [CODE(5), 'order-1']],
    '兩份付費日曆綁同一筆訂單',
  );

  const refunded = await handlePolarEvent(db, config, {
    type: 'order.refunded',
    data: { id: 'order-1', checkout_id: 'checkout-1', product_id: 'prod_test_123', total_amount: 299, refunded_amount: 299, currency: 'USD',
      customer: { email: ACCOUNT, organization_id: 'org_test' } },
  }, 'evt_refund');
  assert.deepEqual(refunded, { outcome: 'recorded', orderId: 'order-1', status: 'refunded' });

  assert.equal(await isUnlockDisabled(db, CODE(4)), true, '退款後第一份付費日曆打不開');
  assert.equal(await isUnlockDisabled(db, CODE(5)), true, '退款後第二份付費日曆打不開');
  assert.equal(await isUnlockDisabled(db, CODE(1)), false, '免費日曆照樣可用');
  assert.equal(await isUnlockDisabled(db, CODE(2)), false, '親友額度日曆照樣可用');
  assert.equal(await isUnlockDisabled(db, CODE(3)), false, '親友額度日曆照樣可用');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM digixmas.gifts WHERE lower(sender_email)=lower($1)', [ACCOUNT]))[0].n, 5, '資料沒有被刪掉，只是被關起來');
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
