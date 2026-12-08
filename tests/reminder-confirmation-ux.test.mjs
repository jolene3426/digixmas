import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const route = readFileSync(new URL('../src/app/api/gift/recipient/route.ts', import.meta.url), 'utf8');
const receiver = readFileSync(new URL('../src/app/gift/[token]/receiver.tsx', import.meta.url), 'utf8');
const earlyArrival = readFileSync(new URL('../src/app/gift/[token]/early-arrival.tsx', import.meta.url), 'utf8');

test('recipient PATCH reports the confirmation email outcome truthfully', () => {
  assert.match(route, /confirmationEmail: 'sent' \| 'unknown' \| 'missing' \| 'not-configured'/);
  assert.match(route, /confirmationEmail = 'not-configured'/);
  assert.match(route, /result === 'sent' \|\| result === 'unknown' \? result : 'missing'/);
  assert.match(route, /return Response\.json\(\{ settings, confirmationEmail \}\)/);
});

test('early arrival popup only follows a sent or unknown confirmation attempt', () => {
  assert.match(receiver, /result\?\.confirmationEmail/);
  assert.match(earlyArrival, /confirmationEmail === "sent" \|\| confirmationEmail === "unknown"/);
  assert.match(earlyArrival, /我們已經寄出確認信，請檢查你的信箱；也可能在「推廣」或垃圾郵件裡。/);
  assert.match(earlyArrival, /We’ve sent a confirmation email\. Please check your inbox — it may be in Promotions or Spam\./);
  assert.match(earlyArrival, /<GiftDialog[^>]*onClose=\{\(\) => setConfirmationOpen\(false\)\}/);
});
