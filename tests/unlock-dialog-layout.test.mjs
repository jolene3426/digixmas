import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dialog = readFileSync(new URL('../src/app/studio/unlock-dialog.tsx', import.meta.url), 'utf8');
import { allowanceLabel } from '../src/app/studio/allowance-label.ts';
const css = readFileSync(new URL('../src/app/studio/workshop-dashboard.module.css', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/app/studio/workshop-dashboard.tsx', import.meta.url), 'utf8');
const dialogCss = readFileSync(new URL('../src/app/studio/gift-editors.css', import.meta.url), 'utf8');

test('解鎖對話框中英文文案逐字符合規格，退款說明在底部', () => {
  for (const copy of [
    'More Christmas surprises?', 'You’ve used up your free calendars', 'Unlimited calendars',
    'Make as many calendar surprises as you like with a one-time payment!', 'Unlock for US$2.99',
    'Have a promo link?', 'Paste link', '‹ Maybe later',
    'Full refunds within 3 days of payment.', 'Calendars made after payment are disabled if refunded.',
    '解鎖更多日曆', '免費額度已用完', '無限日曆', 'NT$88 解鎖', '有優惠連結嗎？', '貼上連結', '‹ 稍後再說',
    '付款後 3 天內可全額退款。', '退款後，付款後建立的日曆會被停用。',
  ]) assert.ok(dialog.includes(copy), copy);
  // 退款聲明兩句分兩行（中英文都是 <br /> 換行）
  assert.match(dialog, /"Full refunds within 3 days of payment\."\)\}<br \/>\{w\("退款後，付款後建立的日曆會被停用。",\s*"Calendars made after payment are disabled if refunded\."\)/);
  assert.match(css, /\.unlockCentered\s*\{[^}]*text-align:\s*center;/s);
  assert.match(css, /\.unlockPaidTitle \{[^}]*text-align: center;/s);
});

test('解鎖對話框中文標題使用霞鶩漫黑 Workshop Marker', () => {
  assert.ok(dialog.includes('title={w("解鎖更多日曆", "More Christmas surprises?")} variant="unlock"'));
  assert.match(
    dialogCss,
    /\.studio\[data-lang=zh\] \.v15-dialog\.v15-unlock h2 \{ font-family: "Workshop Marker", "Workshop Huninn", sans-serif; font-weight: 400; \}/,
  );
  assert.match(css, /font-family: Workshop Marker;\s*src: url\("\/fonts\/LXGWMarkerGothic\.woff2"\) format\("woff2"\);/);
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
    /\.claim \.unlockMessage,\s*\.unlockPaid \.unlockMessage\s*\{[^}]*min-height:\s*2\.2em;[^}]*font-size:\s*12\.5px;[^}]*line-height:\s*1\.35;/s,
  );
});

test('M01 displays remaining allowance even after usage exceeds the limit', () => {
  const label = (remaining, used = 0, exempt = false) => allowanceLabel({ remaining, used, limit: 3, exempt });
  assert.deepEqual(label(0, 5), { en: 'Available: 0 calendars', zh: '可製作：0 個' });
  assert.deepEqual(label(1, 2), { en: 'Available: 1 calendar', zh: '可製作：1 個' });
  assert.deepEqual(label(3), { en: 'Available: 3 calendars', zh: '可製作：3 個' });
  assert.deepEqual(label(null, 5, true), { en: 'Available: unlimited', zh: '可製作：不限' });
  for (const unknown of [null, undefined, -1, NaN, 1.5]) assert.equal(label(unknown), null);
});

test('付費解鎖在優惠連結上方，退款 fine print 在對話框最底部', () => {
  const paid = dialog.indexOf('styles.unlockPaid');
  const promo = dialog.indexOf('styles.claim');
  const later = dialog.indexOf('styles.unlockLater');
  const finePrint = dialog.indexOf('styles.unlockFinePrint');
  assert.ok(paid > -1 && promo > paid && later > promo && finePrint > later);
  const paidBlock = dialog.slice(paid, promo);
  assert.ok(!paidBlock.includes('付款後 3 天內可全額退款'));
  assert.ok(paidBlock.includes('NT$88 解鎖'));
  assert.ok(dialog.slice(promo).includes('有優惠連結嗎？'));
  assert.match(css, /\.unlockFinePrint\s*\{[^}]*padding: 0 24px;[^}]*font-size:\s*12px;[^}]*text-align: center;/s);
});

test('解鎖對話框排版：4px 標題間距、分隔線、藍色按鈕、Back 樣式', () => {
  assert.match(dialogCss, /\.v15-dialog\.v15-unlock h2 \{ margin-bottom: 4px; \}/);
  assert.ok(dialog.includes('styles.unlockDivider'));
  assert.match(css, /\.unlockDivider \{[^}]*border-top: 1px solid/s);
  assert.match(css, /\.claim \.claimRow input \{[^}]*height: 44px;/s);
  assert.match(css, /\.claim \.claimRow button:not\(\[class~="v15-primary"\]\) \{[^}]*height: 44px;[^}]*border-radius: 12px;[^}]*background: #365b73;[^}]*color: #fff;[^}]*white-space: nowrap;/s);
  assert.match(css, /\.unlockPaid button\.paidButton\.paidButton \{[^}]*width: fit-content;[^}]*min-height: 48px;[^}]*border-radius: 999px;[^}]*background: #365b73;[^}]*color: #fff;[^}]*font-size: 16px;[^}]*white-space: nowrap;/s);
  assert.match(css, /\.unlockLater button\.unlockBack \{[^}]*background: transparent;[^}]*box-shadow: none;[^}]*white-space: nowrap;/s);
  assert.doesNotMatch(dialog.slice(dialog.indexOf('styles.unlockLater')), /StitchedButton/);
});

test('額度用完格子內兩行文案，格子下方不再有紅字 quotaNote', () => {
  assert.ok(dashboard.includes('免費額度已用完\\n點擊解鎖'));
  assert.ok(dashboard.includes('Free slots used up\\nTap to unlock'));
  assert.doesNotMatch(dashboard, /data-quota="empty"/);
  assert.doesNotMatch(css, /\.quotaNote\[data-quota="empty"\]/);
  assert.doesNotMatch(dashboard, /data-quota="left"|quotaNote/);
  assert.match(dashboard, /<StitchedButton standalone type="submit">/);
  assert.match(dashboard, /<QuotaLine/);
});
