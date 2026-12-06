import test from 'node:test';
import assert from 'node:assert/strict';
import { createReminderRenderer } from '../src/lib/reminder-copy.ts';

const entry = {subject:'subject', body:'<script>bad</script>', openLabel:'Open', unsubscribeLabel:'Stop'};
const copy = JSON.stringify({sender_done:entry,sender_unbound:entry,start:entry,catchup:entry,final:entry});
test('reminder copy must be supplied and always includes a scoped unsubscribe link', () => {
  assert.throws(() => createReminderRenderer('{}','https://example.test','local-secret'));
  assert.throws(() => createReminderRenderer(copy,'http://example.test','local-secret'));
  const render = createReminderRenderer(copy,'https://example.test','local-secret');
  const confirmation = render({ code:'abcdefghijk2',kind:'recipient_confirm',consentAt:'2026-11-24T01:00:00Z',language:'zh',recipient:'小明',sender:'<Alice>' });
  assert.equal(confirmation.subject,'收到！12 月 19 日見 🎄');
  assert.match(confirmation.html, /小明/);
  assert.match(confirmation.html, /&lt;Alice&gt;/);
  assert.match(confirmation.html, /沒問題，我們會在 12 月 19 日寫信提醒你，第一份驚喜一解鎖就叫你來拆。/);
  assert.match(confirmation.html, /Digi Xmas team/);
  assert.doesNotMatch(confirmation.html, /6:30/);
  assert.match(confirmation.html, /\/gift\/abcdefghijk2\?from=email/);
  assert.match(confirmation.html, /\/api\/gift\/unsubscribe\?token=/);
  const english = render({code:'abcdefghijk2',kind:'recipient_confirm',consentAt:'2026-11-24T01:00:00Z',language:'en',recipient:'Bob',sender:'Alice'});
  assert.equal(english.subject,'Got it! See you on December 19 🎄');
  assert.match(english.html, /Hi Bob, you&#39;re a little early! Alice&#39;s/);
  assert.match(english.html, /Peek at my gift calendar/);
  assert.match(english.html, /reminder on December 19/);
  assert.match(english.html, /Digi Xmas team/);
  for (const [kind,consentAt] of [['start','2026-11-24T01:00:00Z'],['sender_unbound',null]]) {
    const message = render({ code:'abcdefghijk2',kind,consentAt });
    assert.doesNotMatch(message.html, /<script>/);
    assert.match(message.html, /&lt;script&gt;/);
    assert.match(message.html, /https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
  }
});
