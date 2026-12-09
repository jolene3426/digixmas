import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { isBillingEnabled } from '../src/lib/billing.ts';
import { legalDocuments } from '../src/app/studio/legal-documents.ts';
import { loadRoute, stubServer } from './fixtures/route-stubs.mjs';

const ACCOUNT = 'jolene@example.test';
const SECRET = 'whsec_' + Buffer.from('test-webhook-secret-bytes').toString('base64');
const ALL_MIGRATIONS = readdirSync(new URL('../db/migrations/', import.meta.url))
  .filter(file => file.endsWith('.sql'))
  .sort();

async function freshDb(t) {
  const db = new PGlite();
  t.after(() => db.close());
  for (const file of ALL_MIGRATIONS) {
    await db.exec(readFileSync(new URL(`../db/migrations/${file}`, import.meta.url), 'utf8'));
  }
  return {
    db,
    client: { query: async (text, values = []) => (await db.query(text, values)).rows },
  };
}

function sign(body, id, timestamp) {
  const value = createHmac('sha256', Buffer.from(SECRET.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64');
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': `v1,${value}`,
  };
}

test('BILLING_ENABLED 只接受字串 true', () => {
  assert.equal(isBillingEnabled({ BILLING_ENABLED: 'true' }), true);
  for (const value of [undefined, '', 'false', 'TRUE', '1', ' true ']) {
    assert.equal(isBillingEnabled({ BILLING_ENABLED: value }), false, String(value));
  }
});

test('BILLING_ENABLED 關閉時，簽章正確的 Polar webhook 仍會處理', async t => {
  const { db, client } = await freshDb(t);
  await db.query(
    "INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, status) VALUES ('checkout-billing-off',$1,'prod_test_123','TWD',8800,'created')",
    [ACCOUNT],
  );
  stubServer(t, {
    email: ACCOUNT,
    client,
    env: {
      BILLING_ENABLED: 'false',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test',
      POLAR_WEBHOOK_SECRET: SECRET,
      POLAR_SANDBOX_ACCESS_TOKEN: 'polar_oat_test_only',
      POLAR_SANDBOX_PRODUCT_ID: 'prod_test_123',
      POLAR_SANDBOX_ORGANIZATION_ID: 'org_test_456',
    },
  });

  const body = JSON.stringify({
    type: 'order.paid',
    data: {
      id: 'order-billing-off',
      checkout_id: 'checkout-billing-off',
      product_id: 'prod_test_123',
      subtotal_amount: 8800,
      tax_amount: 0,
      total_amount: 8800,
      currency: 'TWD',
      organization_id: 'org_test_456',
      customer: { external_id: ACCOUNT },
    },
  });
  const { POST } = await loadRoute('webhook/polar');
  const response = await POST(new Request('http://localhost/api/webhook/polar', {
    method: 'POST',
    headers: sign(body, 'evt_billing_off', Date.now() / 1000),
    body,
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, outcome: 'unlocked' });
  const orders = await db.query('SELECT status FROM digixmas.polar_orders WHERE id=$1', ['order-billing-off']);
  assert.equal(orders.rows[0]?.status, 'paid');
});

test('付費入口由伺服器開關控制，解鎖對話框有中英文退款揭露', () => {
  const page = readFileSync(new URL('../src/app/studio/page.tsx', import.meta.url), 'utf8');
  const studio = readFileSync(new URL('../src/app/studio/studio.tsx', import.meta.url), 'utf8');
  const dialog = readFileSync(new URL('../src/app/studio/unlock-dialog.tsx', import.meta.url), 'utf8');

  assert.match(page, /billingEnabled=\{isBillingEnabled\(\)\}/);
  assert.doesNotMatch(page + studio + dialog, /NEXT_PUBLIC_BILLING_ENABLED/);
  assert.match(studio, /billingEnabled && wrapError === "quota"/);
  assert.match(studio, /<UnlockDialog billingEnabled=\{billingEnabled\}/);
  assert.match(dialog, /\{billingEnabled && <div className=\{styles\.unlockPaid\}>/);
  assert.match(dialog, /付款後 3 天內可全額退款。/);
  assert.match(dialog, /退款後，付款後建立的日曆會被停用。/);
  assert.match(dialog, /Full refunds within 3 days of payment\."\)\}<br \/>\{w\(/);
  assert.match(dialog, /Calendars made after payment are disabled if refunded\./);
  assert.match(dialog, /NT\$88 解鎖/);
});

test('服務條款中英文都寫明 3 天全額退款與停用後果', () => {
  const zh = legalDocuments.terms.zh.map(paragraph => paragraph.text).join('\n');
  const en = legalDocuments.terms.en.map(paragraph => paragraph.text).join('\n');

  assert.match(zh, /付款後 3 天內寄信到 privacy@digi-xmas\.com 申請全額退款/);
  assert.match(zh, /帳號會回到免費額度/);
  assert.match(zh, /付款後建立的日曆會被停用、無法再開啟/);
  assert.match(zh, /付款前做好的日曆不受影響/);

  assert.match(en, /request a full refund by emailing privacy@digi-xmas\.com within 3 days of payment/);
  assert.match(en, /account returns to the free allowance/);
  assert.match(en, /calendars created after payment will be deactivated and can no longer be opened/);
  assert.match(en, /Calendars made before payment are not affected/);
});
