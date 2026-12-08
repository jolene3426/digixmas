import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dialog = readFileSync(new URL('../src/app/studio/unlock-dialog.tsx', import.meta.url), 'utf8');
const quota = readFileSync(new URL('../src/app/studio/quota-display.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app/studio/workshop-dashboard.module.css', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/app/studio/workshop-dashboard.tsx', import.meta.url), 'utf8');
const dialogCss = readFileSync(new URL('../src/app/studio/gift-editors.css', import.meta.url), 'utf8');

test('解鎖對話框 subtitle 使用置中換行文案，退款揭露是底部 fine print', () => {
  assert.ok(dialog.includes('免費額度已用完\\n選擇付費方案或用優惠連結解鎖'));
  assert.ok(dialog.includes('You’ve used your free calendars.\\nGo paid or unlock with a promo link.'));
  assert.ok(dialog.includes('免費額度已用完\\n用優惠連結解鎖更多日曆'));
  assert.ok(dialog.includes('You’ve used your free calendars.\\nUnlock more with a promo link.'));
  assert.ok(dialog.includes('* 付款後 3 天內可全額退款；退款後付款後建立的日曆會被停用。'));
  assert.ok(dialog.includes('* Full refund within 3 days of payment; if refunded, calendars created after payment will be deactivated.'));
  assert.ok(dialog.includes('付費解鎖：解鎖所有功能並製作無限日曆。*'));
  assert.ok(dialog.includes('Paid plan: unlock every feature and make unlimited calendars.*'));
  assert.ok((dialog.match(/styles\.unlockCentered/g) ?? []).length >= 1);
  assert.match(css, /\.unlockCentered\s*\{[^}]*text-align:\s*center;[^}]*white-space:\s*pre-line;/s);
});

test('解鎖對話框中文標題使用霞鶩漫黑 Workshop Marker', () => {
  assert.ok(dialog.includes('title={w("解鎖更多日曆", "Unlock more calendars")} variant="unlock"'));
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

test('used 大於 limit 時額度顯示不使用誤導分數', () => {
  assert.match(quota, /const overLimit = quota\.used > quota\.limit;/);
  assert.match(quota, /overLimit\s*\?\s*w\(`已做 \$\{quota\.used\} 份`/);
  assert.match(quota, /`Made \$\{quota\.used\} \$\{quota\.used === 1 \? "calendar" : "calendars"\}`/);
  assert.match(quota, /: w\(`已做 \$\{quota\.used\} \/ \$\{quota\.limit\} 份`, `Made \$\{quota\.used\} of \$\{quota\.limit\}`\)/);
  assert.match(quota, /!overLimit && left > 0/);
});

test('付費解鎖在優惠連結上方，退款 fine print 在對話框最底部', () => {
  const paid = dialog.indexOf('styles.unlockPaid');
  const promo = dialog.indexOf('styles.claim');
  const later = dialog.indexOf('styles.unlockLater');
  const finePrint = dialog.indexOf('styles.unlockFinePrint');
  assert.ok(paid > -1 && promo > paid && later > promo && finePrint > later);
  const paidBlock = dialog.slice(paid, promo);
  assert.ok(!paidBlock.includes('付款後 3 天內可全額退款'));
  assert.ok(paidBlock.includes('付費解鎖 · NT$88'));
  assert.ok(dialog.slice(promo).includes('貼上優惠連結'));
  assert.match(css, /\.unlockFinePrint\s*\{[^}]*font-size:\s*11px;/s);
});

test('解鎖對話框間距壓縮，Not now 不需捲動', () => {
  assert.match(css, /\.unlockPaid\s*\{[^}]*margin:\s*10px 0 0;/s);
  assert.match(css, /\.unlockPaid \+ \.claim \{ margin-top: 10px; \}/);
  assert.match(css, /\.unlockLater \{ margin: 12px auto 2px; \}/);
  assert.match(dialogCss, /dialog\.v15-dialog\.v15-unlock \{ padding: 10px 18px 14px; \}/);
  assert.match(dialogCss, /\.v15-dialog\.v15-unlock h2 \{ margin-bottom: 6px; \}/);
});

test('額度用完格子內兩行文案，格子下方不再有紅字 quotaNote', () => {
  assert.ok(dashboard.includes('免費額度已用完\\n點擊解鎖'));
  assert.ok(dashboard.includes('Free slots used up\\nTap to unlock'));
  assert.doesNotMatch(dashboard, /data-quota="empty"/);
  assert.doesNotMatch(css, /\.quotaNote\[data-quota="empty"\]/);
  assert.match(dashboard, /!locked && left !== null/);
});
