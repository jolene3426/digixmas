import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dialog = readFileSync(new URL('../src/app/studio/unlock-dialog.tsx', import.meta.url), 'utf8');
const quota = readFileSync(new URL('../src/app/studio/quota-display.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app/studio/workshop-dashboard.module.css', import.meta.url), 'utf8');

test('解鎖對話框 subtitle 與退款揭露使用置中換行文案', () => {
  assert.ok(dialog.includes('免費額度已用完\\n用優惠連結解鎖或選擇付費方案'));
  assert.ok(dialog.includes('You’ve used your free calendars.\\nUnlock with a promo link or go paid.'));
  assert.ok(dialog.includes('免費額度已用完\\n用優惠連結解鎖更多日曆'));
  assert.ok(dialog.includes('You’ve used your free calendars.\\nUnlock more with a promo link.'));
  assert.ok(dialog.includes('付款後 3 天內可全額退款；\\n退款後付款後建立的日曆會被停用。'));
  assert.ok(dialog.includes('Full refund within 3 days of payment;\\nif refunded, calendars created\\nafter payment will be deactivated.'));
  assert.ok((dialog.match(/styles\.unlockCentered/g) ?? []).length >= 2);
  assert.match(css, /\.unlockCentered\s*\{[^}]*text-align:\s*center;[^}]*white-space:\s*pre-line;/s);
});

test('優惠與付款訊息使用永遠存在的固定高度槽位', () => {
  assert.equal((dialog.match(/data-unlock-message=/g) ?? []).length, 3);
  assert.match(dialog, /data-unlock-message="promo"/);
  assert.match(dialog, /data-unlock-message="paid-check"/);
  assert.match(dialog, /data-unlock-message="paid-start"/);
  assert.doesNotMatch(dialog, /\{error && <p/);
  assert.doesNotMatch(dialog, /\{checkError && <p/);
  assert.doesNotMatch(dialog, /\{paidError && <p/);
  assert.match(
    css,
    /\.claim \.unlockMessage,\s*\.unlockPaid \.unlockMessage\s*\{[^}]*min-height:\s*2\.8em;[^}]*font-size:\s*13px;[^}]*line-height:\s*1\.4;/s,
  );
});

test('used 大於 limit 時額度顯示不使用誤導分數', () => {
  assert.match(quota, /const overLimit = quota\.used > quota\.limit;/);
  assert.match(quota, /overLimit\s*\?\s*w\(`已做 \$\{quota\.used\} 份`/);
  assert.match(quota, /`Made \$\{quota\.used\} \$\{quota\.used === 1 \? "calendar" : "calendars"\}`/);
  assert.match(quota, /: w\(`已做 \$\{quota\.used\} \/ \$\{quota\.limit\} 份`, `Made \$\{quota\.used\} of \$\{quota\.limit\}`\)/);
  assert.match(quota, /!overLimit && left > 0/);
});
