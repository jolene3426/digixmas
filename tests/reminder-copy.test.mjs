import test from 'node:test';
import assert from 'node:assert/strict';
import { createReminderRenderer } from '../src/lib/reminder-copy.ts';

const entry = {subject:'subject', body:'<script>bad</script>', openLabel:'Open', unsubscribeLabel:'Stop'};
const copy = JSON.stringify({sender_done:entry,sender_unbound:entry,start:entry,catchup:entry,final:entry});
test('reminder copy must be supplied and always includes a scoped unsubscribe link', () => {
  assert.throws(() => createReminderRenderer('{}','https://example.test','local-secret'));
  assert.throws(() => createReminderRenderer(copy,'http://example.test','local-secret'));
  const render = createReminderRenderer(copy,'https://example.test','local-secret');
  const confirmation = render({ code:'abcdefghijk2',kind:'sender_done',consentAt:null });
  assert.match(confirmation.html, /href="https:\/\/example\.test\/studio"/);
  assert.doesNotMatch(confirmation.html, /\/workshop/);
  for (const [kind,consentAt] of [['start','2026-11-24T01:00:00Z'],['sender_unbound',null]]) {
    const message = render({ code:'abcdefghijk2',kind,consentAt });
    assert.doesNotMatch(message.html, /<script>/);
    assert.match(message.html, /&lt;script&gt;/);
    assert.match(message.html, /https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
  }
});
