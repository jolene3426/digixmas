import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFinalize } from '../src/lib/finalize-validation.ts';
import { recipientDays, senderDays } from '../src/lib/recipient-view.ts';

const payload = () => ({ idempotencyKey: 'abcdefghijk2', timezone: 'Asia/Taipei', recipientName: 'Friend', gifts: Array.from({length: 7}, (_, i) => ({id: i + 1, date: `2026-12-${19 + i}`, content: {kind: 'letter', note: 'hello'}})) });

test('four stationery and frame values validate, missing stationery preserves old normalized payload', () => {
  const old = validateFinalize(payload());
  assert.equal(old.ok, true);
  assert.equal(Object.hasOwn(old.value.gifts[0].content, 'paper'), false);
  for (const n of [0, 1, 2, 3]) {
    const body = payload();
    body.gifts[0].content.paper = n;
    body.gifts[1].content = {kind: 'photo', image: 'fake_image_12345678', frame: n};
    const result = validateFinalize(body);
    assert.equal(result.ok, true);
    assert.equal(result.value.gifts[0].content.paper, n);
    assert.equal(result.value.gifts[1].content.frame, n);
  }
  for (const invalid of [-1, 4, 1.5, '1', null]) {
    const body = payload(); body.gifts[0].content.paper = invalid;
    assert.ok(validateFinalize(body).issues.some(issue => issue.field === 'paper'));
  }
});

test('appearance follows existing recipient date and sender opened permissions', () => {
  const days = [{day: 1, type: 'letter', style: null, hung_date: null, hung_at: null}];
  const contents = [{day: 1, text: 'hello', details: {paper: 3}, media_url: null}];
  const progress = {opens: [{day: 1, opened_at: null, opened_date: null}]};
  const before = new Date('2026-12-18T10:00:00Z'), after = new Date('2026-12-19T10:00:00Z');
  assert.equal(recipientDays(days, contents, progress, before, 'Asia/Taipei', false)[0].details, null);
  assert.equal(recipientDays(days, contents, progress, after, 'Asia/Taipei', false)[0].details.paper, 3);
  assert.equal(senderDays(days, contents, progress, after, 'Asia/Taipei')[0].details, null);
  progress.opens[0].opened_at = '2026-12-19T10:00:00Z';
  assert.equal(senderDays(days, contents, progress, after, 'Asia/Taipei')[0].details.paper, 3);
});
