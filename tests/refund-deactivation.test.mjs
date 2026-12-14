import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { loadRoute, post, stubServer } from './fixtures/route-stubs.mjs';

const ALL_MIGRATIONS = readdirSync(new URL('../db/migrations/', import.meta.url))
  .filter(file => file.endsWith('.sql'))
  .sort();
const CONFIG = {
  mode: 'sandbox',
  accessToken: 'polar_oat_test_only',
  productId: 'prod_test_123',
  organizationId: 'org_test_456',
};
const SENDER = 'sender@example.test';
const RECIPIENT = 'recipient@example.test';
const FREE_CODE = 'giftcsaaaaaa';
const PAID_CODE = 'giftcsbbbbbb';
const FREE_MEDIA = 'abcdefghijklmnop';
const PAID_MEDIA = 'abcdefghijklmnopq';
const NOW = new Date('2026-12-19T04:00:00Z');

function callableClient(db) {
  const client = async (strings, ...values) => {
    let text = strings[0];
    values.forEach((value, index) => {
      text += `$${index + 1}${strings[index + 1]}`;
    });
    return (await db.query(text, values)).rows;
  };
  client.query = async (text, values = []) => (await db.query(text, values)).rows;
  return client;
}

function paidEvent(orderId, checkoutId) {
  return {
    type: 'order.paid',
    data: {
      id: orderId,
      checkout_id: checkoutId,
      product_id: 'prod_test_123',
      status: 'paid',
      net_amount: 8800,
      subtotal_amount: 8800,
      tax_amount: 781,
      total_amount: 9581,
      amount: 9581,
      currency: 'TWD',
      organization: { id: 'org_test_456' },
      customer: { external_id: SENDER },
    },
  };
}

function refundedEvent(orderId, checkoutId) {
  return {
    type: 'order.refunded',
    data: {
      id: orderId,
      checkout_id: checkoutId,
      product_id: 'prod_test_123',
      status: 'refunded',
      net_amount: 8800,
      subtotal_amount: 8800,
      tax_amount: 781,
      total_amount: 9581,
      amount: 9581,
      refunded_amount: 8800,
      refunded_tax_amount: 781,
      currency: 'TWD',
      organization: { id: 'org_test_456' },
      customer: { external_id: SENDER },
    },
  };
}

async function seedCalendar(db, code, recipientName, recipientEmail, mediaId) {
  await db.query(
    `INSERT INTO digixmas.gifts
       (gift_code, sender_email, sender_name, recipient_name, recipient_email, completed_at)
     VALUES ($1,$2,'Sender',$3,$4,now())`,
    [code, SENDER, recipientName, recipientEmail],
  );
  await db.query(
    "INSERT INTO digixmas.submissions (gift_code, sender_email, status) VALUES ($1,$2,'succeeded')",
    [code, SENDER],
  );
  await db.query(
    "INSERT INTO digixmas.recipient_settings (gift_code, timezone) VALUES ($1,'Asia/Taipei')",
    [code],
  );
  await db.query(
    'INSERT INTO digixmas.gift_content (gift_code, day, media_url) VALUES ($1,1,$2)',
    [code, `media:${mediaId}`],
  );
  await db.query(
    `INSERT INTO digixmas.submission_media
       (gift_code, media_id, sender_email, kind, content_type, status, sha256)
     VALUES ($1,$2,$3,'photo','image/png','ready',$4)`,
    [code, mediaId, SENDER, 'a'.repeat(64)],
  );
  await db.query(
    "INSERT INTO digixmas.opens (gift_code, day, opened_date) VALUES ($1,1,'2026-12-19')",
    [code],
  );
}

async function seedCheckout(db, id) {
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status) VALUES ($1,$2,'prod_test_123','TWD',8800,'created')",
    [id, SENDER],
  );
}

test('全額退款停用、重新付款恢復、再次全額退款再停用；免費日曆全程正常', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL_MIGRATIONS) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  }
  const client = callableClient(db);
  stubServer(t, {
    email: RECIPIENT,
    client,
    env: {
      VERCEL_ENV: 'preview',
      DIGIXMAS_PREVIEW_CLOCK_GIFT: PAID_CODE,
      DIGIXMAS_PREVIEW_CLOCK_TIME: NOW.toISOString(),
    },
  });
  // Import after stubServer so modules that reach `@/lib/db` through
  // progress/account-store get the in-memory client, not the real Neon one.
  const { dashboard } = await import('../src/lib/account-store.ts');
  const { resolveInvite, unclaimedInviteGreeting } = await import('../src/lib/invite-store.ts');
  const { authorizedMediaPath, authorizedMediaPaths } = await import('../src/lib/media-access.ts');
  const { bindUnlockForCalendar, handlePolarEvent } = await import('../src/lib/polar-store.ts');

  await seedCalendar(db, FREE_CODE, 'Free Friend', RECIPIENT, FREE_MEDIA);
  await seedCheckout(db, 'checkout-1');
  await handlePolarEvent(client, CONFIG, paidEvent('order-1', 'checkout-1'), 'evt_paid_1');
  await seedCalendar(db, PAID_CODE, 'Paid Friend', null, PAID_MEDIA);
  assert.equal(await bindUnlockForCalendar(client, SENDER, PAID_CODE), 'order-1');
  assert.equal((await unclaimedInviteGreeting(client, PAID_CODE, undefined))?.startEarly, false);
  await db.exec('ALTER TABLE digixmas.gifts ADD COLUMN IF NOT EXISTS allow_early_start boolean NOT NULL DEFAULT false');
  await db.query('UPDATE digixmas.gifts SET allow_early_start=true WHERE gift_code=$1', [PAID_CODE]);
  assert.equal((await unclaimedInviteGreeting(client, PAID_CODE, undefined))?.startEarly, true);


  const recipientRoute = await loadRoute('gift/recipient');
  const openRoute = await loadRoute('gift/open');
  const patchPaid = () => recipientRoute.PATCH(new Request('http://127.0.0.1/api/gift/recipient', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ giftCode: PAID_CODE, timezone: 'Asia/Taipei', name: 'Recipient' }),
  }));
  const openPaid = () => openRoute.POST(post({ giftCode: PAID_CODE, day: 1, timezone: 'Asia/Taipei' }));
  const sentById = async () => {
    const data = await dashboard(client, SENDER, 'Asia/Taipei', NOW);
    return new Map(data.sent.map(item => [item.id, item]));
  };

  // 第一次全額退款：付費卡片標記 refunded/deactivated，免費卡片不變。
  await handlePolarEvent(client, CONFIG, refundedEvent('order-1', 'checkout-1'), 'evt_refund_1');
  let sent = await sentById();
  assert.deepEqual(
    { refunded: sent.get(PAID_CODE).refunded, deactivated: sent.get(PAID_CODE).deactivated },
    { refunded: true, deactivated: true },
  );
  assert.deepEqual(
    { refunded: sent.get(FREE_CODE).refunded, deactivated: sent.get(FREE_CODE).deactivated },
    { refunded: false, deactivated: false },
  );
  assert.equal((await resolveInvite(client, PAID_CODE, SENDER, 'Asia/Taipei', undefined)).status, 404);
  assert.equal((await resolveInvite(client, PAID_CODE, RECIPIENT, 'Asia/Taipei', undefined)).status, 404);
  assert.equal(await unclaimedInviteGreeting(client, PAID_CODE, undefined), null);
  assert.equal((await resolveInvite(client, FREE_CODE, SENDER, 'Asia/Taipei', undefined)).action, 'preview');

  await db.query('UPDATE digixmas.gifts SET recipient_email=$1 WHERE gift_code=$2', [RECIPIENT, PAID_CODE]);
  assert.equal(await authorizedMediaPath(client, PAID_CODE, 1, RECIPIENT, NOW), null);
  assert.equal((await authorizedMediaPaths(client, PAID_CODE, [1], RECIPIENT, NOW)).size, 0);
  assert.equal(
    await authorizedMediaPath(client, FREE_CODE, 1, RECIPIENT, NOW),
    `digixmas/${FREE_CODE}/${FREE_MEDIA}`,
  );
  assert.equal((await patchPaid()).status, 404);
  assert.equal((await openPaid()).status, 404);

  // 重新付款：同一批停用日曆改綁新訂單並自動恢復。
  await seedCheckout(db, 'checkout-2');
  const repaid = await handlePolarEvent(client, CONFIG, paidEvent('order-2', 'checkout-2'), 'evt_paid_2');
  assert.deepEqual(repaid.giftCodes, [PAID_CODE]);
  const restored = await db.query(
    'SELECT order_id, enabled, disabled_reason, disabled_at FROM digixmas.calendar_unlocks WHERE gift_code=$1',
    [PAID_CODE],
  );
  assert.deepEqual(restored.rows[0], {
    order_id: 'order-2',
    enabled: true,
    disabled_reason: null,
    disabled_at: null,
  });
  sent = await sentById();
  assert.equal(sent.get(PAID_CODE).refunded, false);
  assert.equal(sent.get(PAID_CODE).deactivated, false);
  assert.equal((await resolveInvite(client, PAID_CODE, SENDER, 'Asia/Taipei', undefined)).action, 'preview');
  assert.equal((await resolveInvite(client, PAID_CODE, RECIPIENT, 'Asia/Taipei', undefined)).action, 'enter');
  assert.equal(
    await authorizedMediaPath(client, PAID_CODE, 1, RECIPIENT, NOW),
    `digixmas/${PAID_CODE}/${PAID_MEDIA}`,
  );
  assert.equal((await patchPaid()).status, 200);
  assert.equal((await openPaid()).status, 200);

  // 新訂單再次全額退款：同一批日曆再次停用，免費日曆仍正常。
  await handlePolarEvent(client, CONFIG, refundedEvent('order-2', 'checkout-2'), 'evt_refund_2');
  sent = await sentById();
  assert.equal(sent.get(PAID_CODE).refunded, true);
  assert.equal(sent.get(PAID_CODE).deactivated, true);
  assert.equal(sent.get(FREE_CODE).refunded, false);
  assert.equal(sent.get(FREE_CODE).deactivated, false);
  assert.equal((await resolveInvite(client, PAID_CODE, SENDER, 'Asia/Taipei', undefined)).status, 404);
  assert.equal((await resolveInvite(client, PAID_CODE, RECIPIENT, 'Asia/Taipei', undefined)).status, 404);
  assert.equal(await authorizedMediaPath(client, PAID_CODE, 1, RECIPIENT, NOW), null);
  assert.equal(
    await authorizedMediaPath(client, FREE_CODE, 1, RECIPIENT, NOW),
    `digixmas/${FREE_CODE}/${FREE_MEDIA}`,
  );
  assert.equal((await patchPaid()).status, 404);
  assert.equal((await openPaid()).status, 404);
});

test('workshop 停用卡片不可點、灰暗，並顯示中英文退款狀態', () => {
  const dashboardSource = readFileSync(
    new URL('../src/app/studio/workshop-dashboard.tsx', import.meta.url),
    'utf8',
  );
  const css = readFileSync(
    new URL('../src/app/studio/workshop-dashboard.module.css', import.meta.url),
    'utf8',
  );

  assert.match(dashboardSource, /refunded: boolean/);
  assert.match(dashboardSource, /deactivated: boolean/);
  assert.match(dashboardSource, /const refunded = item\.refunded \|\| item\.deactivated/);
  assert.match(dashboardSource, /disabled=\{!item\.shareKey \|\| refunded\}/);
  assert.match(dashboardSource, /data-refunded=\{refunded \? "true" : undefined\}/);
  assert.match(dashboardSource, /已退款，無法打開/);
  assert.match(dashboardSource, /Refunded — locked/);
  assert.match(css, /button\.madeCard\[data-refunded="true"\]/);
  assert.match(css, /filter: grayscale\(\.75\)/);
  assert.match(css, /opacity: \.58/);
  assert.match(css, /cursor: not-allowed/);
});
