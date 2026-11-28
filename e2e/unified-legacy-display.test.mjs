import assert from 'node:assert/strict';
import { recipientCalendar } from '../src/app/gift/[token]/unified-recipient.ts';

const day = (day, unlocked, details) => ({ day, date: `2026-12-${18 + day}`, type: 'letter', unlocked, text: unlocked ? `內容 ${day}` : null, details, mediaAvailable: false, openedAt: unlocked ? '2026-12-19' : null, hangingAt: null });
const result = { action: 'enter', recipientName: '假收件人', settings: null, days: [day(1, true, { legacyTitle: '舊標題七', legacyLabel: '舊標籤七' }), day(2, false, { legacyTitle: '不得顯示', legacyLabel: '不得顯示' }), day(3, true, {})] };
const slots = recipientCalendar('test', result, 'Asia/Taipei').slots;
assert.equal(slots[0].date, '2026-12-19');
assert.equal(slots[0].content.title, '舊標題七');
assert.equal(slots[0].label, '舊標籤七');
assert.equal(slots[1].content, null);
assert.equal(slots[1].label, '');
assert.equal(slots[2].content.title, '');
assert.equal(slots[2].label, '');
console.log('PASS legacy details follow unlocked date; locked and absent values remain hidden');
