// finalize 回的 shareUrl 要用這次請求實際打到的來源組：每個 Preview 部署
// 都有自己的網址，APP_ORIGIN 是固定寫死的專案別名，用它組的連結會缺部署
// 那段（成功頁文字框的連結就對不上使用者實際在用的站）。本地／測試請求
// 不是 https 時退回 APP_ORIGIN。
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { freshPromoDb } from './fixtures/promo-db.mjs';
import { post, loadRoute, stubServer } from './fixtures/route-stubs.mjs';

const EMAIL = 'share-url@example.test';
const ENV = { AUTH_SECRET: 'test-secret-value-at-least-32-chars', APP_ORIGIN: 'https://app-origin.example.test' };

const CODE_1 = 'akyqvdmhe2pq';
const CODE_2 = 'acqvdmhe2pqr';

async function setup(t) {
  const { client } = await freshPromoDb(t);
  stubServer(t, { email: EMAIL, client, env: ENV });
  return client;
}

const giftBody = code => ({
  idempotencyKey: code,
  timezone: 'Asia/Taipei',
  recipientName: 'Friend',
  gifts: Array.from({ length: 7 }, (_, index) => ({ id: index + 1, date: `2026-12-${19 + index}`, content: { kind: 'snow' } })),
});

function postTo(url, body) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function finalize(code, url) {
  const submissions = await loadRoute('gift/submissions');
  const registered = await submissions.POST(post({ idempotencyKey: code }));
  assert.equal(registered.status, 200);
  const finalizeRoute = await loadRoute('gift/finalize');
  const finalized = await finalizeRoute.POST(postTo(url, giftBody(code)));
  const body = await finalized.json().catch(() => ({}));
  assert.equal(finalized.status, 201, JSON.stringify(body));
  return body.shareUrl;
}

test('https 請求用請求來源組 shareUrl，不用 APP_ORIGIN', async t => {
  await setup(t);
  const shareUrl = await finalize(CODE_1, 'https://digixmas-isolated-preview-8pqboe7vo-jolenes-projects-4a6649e1.vercel.app/api/gift/finalize');
  assert.equal(shareUrl, `https://digixmas-isolated-preview-8pqboe7vo-jolenes-projects-4a6649e1.vercel.app/gift/${CODE_1}`);
});

test('非 https 請求退回 APP_ORIGIN', async t => {
  await setup(t);
  const shareUrl = await finalize(CODE_2, 'http://127.0.0.1/api/test');
  assert.equal(shareUrl, `https://app-origin.example.test/gift/${CODE_2}`);
});
