import test from 'node:test';
import assert from 'node:assert/strict';
import { createReminderRenderer, cleanSenderName, splitCopyLines } from '../src/lib/reminder-copy.ts';

const entry = { subject: 'subject', body: '<script>bad</script>', openLabel: 'Open <gift> & go', unsubscribeLabel: 'Stop' };
const copy = JSON.stringify({ sender_done: entry, sender_unbound: entry, start: entry, catchup: entry, final: entry });
const mail = { from: 'DigiXmas <gifts@digi-xmas.com>', replyTo: 'hello@digi-xmas.com' };

test('reminder copy must be supplied and always includes a scoped unsubscribe link', () => {
  assert.throws(() => createReminderRenderer('{}', 'https://example.test', 'local-secret'));
  assert.throws(() => createReminderRenderer(copy, 'http://example.test', 'local-secret'));
  assert.throws(() => createReminderRenderer(JSON.stringify({ ...JSON.parse(copy), start: { ...entry, heading: '  ' } }), 'https://example.test', 'local-secret'));
  const render = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail);
  const confirmation = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: '<Alice>' });
  assert.equal(confirmation.subject, '收到！12 月 19 日見 🎄');
  assert.match(confirmation.html, /小明/);
  assert.match(confirmation.html, /&lt;Alice&gt;/);
  assert.match(confirmation.html, /小明，你的禮物還在包裝中 🎁/);
  assert.match(confirmation.html, /沒問題，我們會在 12 月 19 日寫信提醒你，第一份驚喜一解鎖就叫你來拆。/);
  assert.match(confirmation.html, /Digi Xmas team/);
  assert.doesNotMatch(confirmation.html, /6:30/);
  assert.match(confirmation.html, /\/gift\/abcdefghijk2\?from=email/);
  assert.match(confirmation.html, /\/api\/gift\/unsubscribe\?token=/);
  const english = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: 'Bob', sender: 'Alice' });
  assert.equal(english.subject, 'Got it! See you on December 19 🎄');
  assert.match(english.html, /Bob, your gift is still being wrapped 🎁/);
  assert.match(english.html, /Hi Bob, you&#39;re a little early! Alice&#39;s/);
  assert.match(english.html, /Peek at my gift calendar/);
  assert.match(english.html, /reminder on December 19/);
  assert.match(english.html, /Digi Xmas team/);
  for (const [kind, consentAt] of [['start', '2026-11-24T01:00:00Z'], ['sender_unbound', null]]) {
    const message = render({ code: 'abcdefghijk2', kind, consentAt });
    assert.doesNotMatch(message.html, /<script>/);
    assert.match(message.html, /&lt;script&gt;/);
    assert.match(message.html, /https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
  }
});

test('every mail kind uses the same inline-only layout with centred max-width column', () => {
  const withHeadings = JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(copy)).map(kind => [kind, { ...entry, heading: `Heading ${kind}` }])));
  const render = createReminderRenderer(withHeadings, 'https://example.test', 'local-secret', mail);
  for (const kind of ['recipient_confirm', 'sender_unbound', 'start', 'catchup', 'final']) {
    const message = render({ code: 'abcdefghijk2', kind, consentAt: kind === 'sender_unbound' ? null : '2026-11-24T01:00:00Z', language: 'en', recipient: '<Bob>', sender: 'Alice' });
    assert.match(message.html, /^<table role="presentation" width="100%"/);
    assert.match(message.html, /bgcolor="#f8f6f1"/);
    assert.match(message.html, /max-width:560px;margin:0 auto/);
    assert.match(message.html, /color:#a12f2b;">DigiXmas</);
    assert.match(message.html, /font-size:28px;line-height:1\.3;font-weight:bold;color:#63391f;">(Heading \w+|&lt;Bob&gt;, your gift is still being wrapped 🎁|subject)</);
    assert.match(message.html, /bgcolor="#a12f2b" style="background-color:#a12f2b;border:2px solid #ffffff;border-radius:999px;padding:14px 32px/);
    assert.match(message.html, /font-size:16px;font-weight:bold;line-height:20px;"><a href="https:\/\/example\.test\/gift\/abcdefghijk2\?from=email"/);
    assert.ok(message.html.indexOf('/api/gift/unsubscribe?token=') > message.html.indexOf('/gift/abcdefghijk2?from=email'), 'unsubscribe link comes after the open button');
    assert.doesNotMatch(message.html, /class=|<style|<link|<script/i);
    assert.doesNotMatch(message.html, /--[\w-]+:/, 'no CSS variables');
    assert.match(message.html, /font-size:12px;text-decoration:underline;">(Stop|Unsubscribe)</);
    if (kind !== 'recipient_confirm') {
      assert.match(message.html, /Heading \w+/);
      assert.match(message.html, /Open &lt;gift&gt; &amp; go/);
    } else {
      assert.match(message.html, /&lt;Bob&gt;, your gift is still being wrapped 🎁/);
      assert.match(message.html, /Peek at my gift calendar/);
    }
  }
  const fallback = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail)({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en' });
  assert.match(fallback.html, /font-size:28px[^>]*>subject</);
});

test('each body line becomes its own paragraph with its own spacing', () => {
  const multi = JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(copy)).map(kind => [kind, { ...entry, body: 'First line\nSecond line\n\nDigi Xmas team' }])));
  const { html } = createReminderRenderer(multi, 'https://example.test', 'local-secret', mail)({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en' });
  assert.match(html, /padding:0 0 16px;[^>]*>First line</);
  assert.match(html, /padding:0 0 16px;[^>]*>Second line</);
  assert.doesNotMatch(html, /<br/, 'no hard line breaks inside one paragraph');
  const signature = /<td align="center" style="padding:0 0 8px;[^>]*>Digi Xmas team</.exec(html);
  assert.ok(signature, 'the last line is the signature under the button');
  assert.ok(html.indexOf('Digi Xmas team') > html.indexOf('border-radius:999px'), 'signature sits below the button');
  assert.ok(html.indexOf('/api/gift/unsubscribe?token=') > html.indexOf('Digi Xmas team'), 'unsubscribe sits at the bottom');
  assert.deepEqual(splitCopyLines('a\n\n  b  \n'), ['a', 'b']);
});

test('all interpolated text is escaped in both html and plain text', () => {
  const evil = JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(copy)).map(kind => [kind, { ...entry, heading: 'a <b> "c"', body: `x <y> & 'z'\n<img src=x onerror=alert(1)>` }])));
  const message = createReminderRenderer(evil, 'https://example.test', 'local-secret', mail)({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: '<b>', sender: 'A"' });
  assert.match(message.html, /a &lt;b&gt; &quot;c&quot;/);
  assert.match(message.html, /x &lt;y&gt; &amp; &#39;z&#39;/);
  assert.match(message.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(message.html, /<img/);
  assert.match(message.text, /a &lt;b&gt; &quot;c&quot;/);
  assert.match(message.text, /x &lt;y&gt; &amp; &#39;z&#39;/);
  assert.doesNotMatch(message.text, /<(img|b)>/);
});

test('plain text version carries heading, body, signature and the unsubscribe link', () => {
  const render = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail);
  const message = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: 'Bob', sender: 'Alice' });
  const lines = message.text.split('\n');
  assert.equal(lines[0], 'Bob, your gift is still being wrapped 🎁');
  assert.ok(lines.includes('Hi Bob, you&#39;re a little early! Alice&#39;s Christmas surprise for you is still being wrapped 🎁'));
  assert.ok(lines.includes('Digi Xmas team'));
  assert.match(message.text, /\nUnsubscribe: https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
  assert.doesNotMatch(message.text, /<[a-z]/i, 'plain text has no tags');
  const chinese = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: 'Alice' });
  assert.equal(chinese.text.split('\n')[0], '小明，你的禮物還在包裝中 🎁');
  assert.match(chinese.text, /\n取消訂閱: https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
});

test('placeholder copy from REMINDER_COPY_JSON is filled with real names for every reminder kind', () => {
  const placeholderCopy = (text) => JSON.stringify(Object.fromEntries(
    ['sender_unbound', 'start', 'catchup', 'final'].map(kind => [kind, {
      subject: text.subject, heading: text.heading, body: text.body, openLabel: text.openLabel, unsubscribeLabel: 'Stop',
    }])
  ));
  const zh = placeholderCopy({
    subject: '嗨 {recipient}，{sender} 為你準備了禮物',
    heading: '{recipient}，{sender} 的禮物',
    body: '嗨 {recipient}，{sender} 為你準備了禮物\n\nDigi Xmas team',
    openLabel: '{recipient} 的禮物日曆',
  });
  const en = placeholderCopy({
    subject: 'Hi {recipient}, {sender} made this',
    heading: '{recipient}, a gift from {sender}',
    body: 'Hi {recipient}, {sender} made this.\n\nDigi Xmas team',
    openLabel: "Open {recipient}'s calendar",
  });
  const renderZh = createReminderRenderer(zh, 'https://example.test', 'local-secret', mail);
  const renderEn = createReminderRenderer(en, 'https://example.test', 'local-secret', mail);
  for (const kind of ['start', 'catchup', 'final', 'sender_unbound']) {
    const consentAt = kind === 'sender_unbound' ? null : '2026-11-24T01:00:00Z';
    const c = renderZh({ code: 'abcdefghijk2', kind, consentAt, language: 'zh', recipient: '小明', sender: 'Alice' });
    const e = renderEn({ code: 'abcdefghijk2', kind, consentAt, language: 'en', recipient: 'Bob', sender: 'Alice' });
    for (const message of [c, e]) {
      assert.doesNotMatch(message.subject, /\{recipient\}|\{sender\}/, 'subject has no leftover placeholder');
      assert.doesNotMatch(message.html, /\{recipient\}|\{sender\}/, 'html has no leftover placeholder');
      assert.doesNotMatch(message.text, /\{recipient\}|\{sender\}/, 'text has no leftover placeholder');
    }
    assert.equal(c.subject, '嗨 小明，Alice 為你準備了禮物');
    assert.match(c.html, /小明，Alice 的禮物/);
    assert.match(c.text, /嗨 小明，Alice 為你準備了禮物/);
    assert.match(c.html, /小明 的禮物日曆/);
    assert.equal(e.subject, 'Hi Bob, Alice made this');
    assert.match(e.html, /Bob, a gift from Alice/);
    assert.match(e.text, /Hi Bob, Alice made this\./);
  }
  // A reminder with no names must leave no braces behind, only empty strings.
  const bare = renderEn({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en' });
  assert.doesNotMatch(bare.html, /\{recipient\}|\{sender\}/);
  assert.doesNotMatch(bare.text, /\{recipient\}|\{sender\}/);
  assert.equal(bare.subject, 'Hi ,  made this');
});

test('names substituted into copy are escaped afterwards in html and plain text', () => {
  const dirty = JSON.stringify(Object.fromEntries(
    ['sender_unbound', 'start', 'catchup', 'final'].map(kind => [kind, {
      subject: 'Hi {recipient} from {sender}', heading: '{recipient}', body: 'Hi {recipient}\n\n{sender}', openLabel: 'Open', unsubscribeLabel: 'Stop',
    }])
  ));
  const message = createReminderRenderer(dirty, 'https://example.test', 'local-secret', mail)(
    { code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: '<b>Bob</b>', sender: 'A "q" & <x>' }
  );
  assert.doesNotMatch(message.html, /<b>|<\/b>|<x>/);
  assert.match(message.html, /&lt;b&gt;Bob&lt;\/b&gt;/);
  assert.match(message.html, /A &quot;q&quot; &amp; &lt;x&gt;/);
  assert.match(message.text, /&lt;b&gt;Bob&lt;\/b&gt;/);
  assert.doesNotMatch(message.text, /<b>Bob<\/b>/);
  // The built-in confirmation copy keeps its previous behaviour (sender cleaned for the From header).
  const confirm = createReminderRenderer(dirty, 'https://example.test', 'local-secret', mail)(
    { code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: 'Alice' }
  );
  assert.equal(confirm.subject, '收到！12 月 19 日見 🎄');
  assert.match(confirm.html, /小明，你的禮物還在包裝中 🎁/);
});

test('sender display name follows the recipient language, hides unsafe characters and keeps only the RESEND_FROM address', () => {
  const render = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail);
  const zh = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'zh', sender: 'Alice' });
  assert.equal(zh.from, 'Alice 的聖誕禮物 <gifts@digi-xmas.com>');
  const en = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', sender: 'Alice' });
  assert.equal(en.from, "Alice's Christmas gift <gifts@digi-xmas.com>");
  assert.equal(en.replyTo, 'hello@digi-xmas.com');
  const bareAddress = createReminderRenderer(copy, 'https://example.test', 'local-secret', { from: 'gifts@digi-xmas.com' })({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', sender: 'Alice' });
  assert.equal(bareAddress.from, "Alice's Christmas gift <gifts@digi-xmas.com>");
  assert.equal(bareAddress.replyTo, 'gifts@digi-xmas.com');
  const dirty = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', sender: ' E\nv"i<l> \r\n Bob ' });
  assert.equal(dirty.from, "Evil Bob's Christmas gift <gifts@digi-xmas.com>");
  const long = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', sender: 'N'.repeat(400) });
  assert.ok(long.from.length < 200, 'truncated so the header stays valid');
  assert.ok(long.from.includes('…') && long.from.endsWith('<gifts@digi-xmas.com>'));
  const empty = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en', sender: '  ' });
  assert.equal(empty.from, 'DigiXmas gift <gifts@digi-xmas.com>');
  assert.equal(cleanSenderName('A<b>"c"\'d\\e\nf'), 'Abcdef');
});
