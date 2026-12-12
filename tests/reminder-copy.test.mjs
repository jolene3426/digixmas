import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createReminderRenderer, cleanSenderName, splitCopyLines } from '../src/lib/reminder-copy.ts';

const entry = { subject: 'subject', body: '<script>bad</script>', openLabel: 'Open <gift> & go', unsubscribeLabel: 'Stop' };
const copy = JSON.stringify({ sender_done: entry, sender_unbound: entry, start: entry, catchup: entry, final: entry });
const mail = { from: 'DigiXmas <gifts@digi-xmas.com>', replyTo: 'hello@digi-xmas.com' };
// The real, approved copy from 信件草稿 v2（2026/12/06）, kept as a sample under docs/.
const docCopy = readFileSync(new URL('../docs/reminder-copy-sample.json', import.meta.url), 'utf8');

test('reminder copy must be supplied and always includes a scoped unsubscribe link', () => {
  assert.throws(() => createReminderRenderer('{}', 'https://example.test', 'local-secret'));
  assert.throws(() => createReminderRenderer(copy, 'http://example.test', 'local-secret'));
  assert.throws(() => createReminderRenderer(JSON.stringify({ ...JSON.parse(copy), start: { ...entry, heading: '  ' } }), 'https://example.test', 'local-secret'));
  const render = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail);
  const confirmation = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: '<Alice>' });
  assert.equal(confirmation.subject, '收到！12 月 19 日見！🎄');
  assert.match(confirmation.html, /嗨 小明，/);
  assert.match(confirmation.html, /&lt;Alice&gt; 為你準備的聖誕驚喜/);
  assert.match(confirmation.html, /聖誕驚喜，已經好好收著了 🎁/);
  assert.match(confirmation.html, /12 月 19 日那天我們會寄信提醒你/);
  assert.doesNotMatch(confirmation.html, /還在包裝中/);
  assert.match(confirmation.html, /DigiXmas Team/);
  assert.doesNotMatch(confirmation.html, /6:30/);
  // The confirmation button returns the recipient to their own workshop, not a locked calendar.
  assert.match(confirmation.html, /href="https:\/\/example\.test\/studio"/);
  assert.match(confirmation.html, /偷看一下我的聖誕工作坊/);
  assert.doesNotMatch(confirmation.html, /\/gift\/abcdefghijk2/);
  assert.match(confirmation.html, /\/api\/gift\/unsubscribe\?token=/);
  const english = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: 'Bob', sender: 'Alice' });
  assert.equal(english.subject, 'Got it! See you on Dec. 19th! 🎄');
  assert.match(english.html, /Hi Bob,/);
  assert.match(english.html, /Christmas surprise from Alice is safe and sound/);
  assert.match(english.html, /Peek at my Christmas workshop/);
  assert.match(english.html, /email reminder on December 19/);
  assert.match(english.html, /DigiXmas Team/);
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
  for (const kind of ['sender_unbound', 'start', 'catchup', 'final']) {
    const message = render({ code: 'abcdefghijk2', kind, consentAt: kind === 'sender_unbound' ? null : '2026-11-24T01:00:00Z', language: 'en', recipient: '<Bob>', sender: 'Alice' });
    // The body must open with the layout table. Only the font declaration may precede it.
    assert.match(message.html, /^(?:<style[^>]*>[\s\S]*?<\/style>)?<table role="presentation" width="100%"/);
    assert.match(message.html, /bgcolor="#f8f6f1"/);
    assert.match(message.html, /max-width:560px;margin:0 auto/);
    assert.match(message.html, /color:#a12f2b;">DigiXmas</);
    assert.match(message.html, /font-size:28px;line-height:1\.3;font-weight:bold;color:#63391f;[^"]*">Heading \w+</);
    assert.match(message.html, /bgcolor="#a12f2b"/);
    // The 2px white seam is now its own cell so Gmail/Outlook cannot drop it.
    assert.match(message.html, /bgcolor="#ffffff" data-digixmas-cta="1" style="background-color:#ffffff;border-radius:999px;padding:2px;"/);
    assert.match(message.html, /border-radius:999px;padding:12px 30px/);
    assert.match(message.html, /font-size:16px;font-weight:bold;line-height:20px;"><a href="https:\/\/example\.test\/gift\/abcdefghijk2\?from=email"/);
    assert.ok(message.html.indexOf('/api/gift/unsubscribe?token=') > message.html.indexOf('/gift/abcdefghijk2?from=email'), 'unsubscribe link comes after the open button');
    // Layout stays inline-only: no classes, no <link>, no <script>. A single <style> block is allowed
    // and may only hold @font-face rules, because clients that strip it just fall back to Arial.
    assert.doesNotMatch(message.html, /class=|<link|<script/i);
    const styleBlocks = message.html.match(/<style[^>]*>[\s\S]*?<\/style>/gi) ?? [];
    assert.equal(styleBlocks.length, 1, 'exactly one style block');
    const stripped = styleBlocks[0].replace(/<style[^>]*>/i, '').replace(/<\/style>/i, '');
    assert.equal(stripped.replace(/@font-face\{[^}]*\}/g, '').trim(), '', 'the style block only declares fonts');
    assert.equal((styleBlocks[0].match(/@font-face\{/g) ?? []).length, 4, 'four font faces declared');
    // Fonts must be absolute https URLs on the configured origin, otherwise Apple Mail cannot load them.
    assert.match(styleBlocks[0], /url\('https:\/\/example\.test\/fonts\/LXGWMarkerGothic\.woff2'\)/);
    assert.match(styleBlocks[0], /url\('https:\/\/example\.test\/fonts\/Huninn\.woff2'\)/);
    assert.match(styleBlocks[0], /url\('https:\/\/example\.test\/fonts\/Comic_CAT\.otf'\)/);
    assert.match(styleBlocks[0], /url\('https:\/\/example\.test\/fonts\/Manrope\.woff2'\)/);
    assert.doesNotMatch(message.html, /--[\w-]+:/, 'no CSS variables');
    assert.match(message.html, /font-size:12px;text-decoration:underline;">(Stop|Unsubscribe)</);
    assert.match(message.html, /Open &lt;gift&gt; &amp; go/);
  }
  // The confirmation mail keeps its own built-in copy and sends the reader to their workshop.
  const confirm = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: '<Bob>', sender: 'Alice' });
  assert.match(confirm.html, /Got it! See you on Dec\. 19th! 🎄/);
  assert.match(confirm.html, /Peek at my Christmas workshop/);
  assert.match(confirm.html, /href="https:\/\/example\.test\/studio"/);
  const fallback = createReminderRenderer(copy, 'https://example.test', 'local-secret', mail)({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en' });
  assert.match(fallback.html, /font-size:28px[^>]*>subject</);
});

test('each body line becomes its own paragraph with its own spacing', () => {
  const multi = JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(copy)).map(kind => [kind, { ...entry, body: 'First line\nSecond line' }])));
  const { html } = createReminderRenderer(multi, 'https://example.test', 'local-secret', mail)({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'en' });
  assert.match(html, /padding:0 0 16px;[^>]*>First line</);
  assert.match(html, /padding:0 0 16px;[^>]*>Second line</);
  assert.doesNotMatch(html, /<br/, 'no hard line breaks inside one paragraph');
  const signature = /<td align="center" style="padding:0 0 8px;[^>]*>DigiXmas Team</.exec(html);
  assert.ok(signature, 'the last line is the signature under the button');
  assert.ok(html.indexOf('DigiXmas Team') > html.indexOf('border-radius:999px'), 'signature sits below the button');
  assert.ok(html.indexOf('/api/gift/unsubscribe?token=') > html.indexOf('DigiXmas team'), 'unsubscribe sits at the bottom');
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
  assert.equal(lines[0], 'Got it! See you on Dec. 19th! 🎄');
  assert.ok(message.text.includes('Hi Bob,'), 'plain text opens with Hi Bob,');
  assert.ok(message.text.includes('Christmas surprise from Alice is safe and sound'), 'plain text names the sender');
  assert.ok(message.text.includes('Peek at my Christmas workshop: https://example.test/studio'), 'plain text carries the workshop button as a URL');
  assert.ok(lines.includes('DigiXmas Team'));
  assert.match(message.text, /\nUnsubscribe: https:\/\/example\.test\/api\/gift\/unsubscribe\?token=/);
  assert.doesNotMatch(message.text, /<[a-z]/i, 'plain text has no tags');
  const chinese = render({ code: 'abcdefghijk2', kind: 'recipient_confirm', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: 'Alice' });
  assert.equal(chinese.text.split('\n')[0], '收到！12 月 19 日見！🎄');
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
    body: '嗨 {recipient}，{sender} 為你準備了禮物\n\nDigiXmas team',
    openLabel: '{recipient} 的禮物日曆',
  });
  const en = placeholderCopy({
    subject: 'Hi {recipient}, {sender} made this',
    heading: '{recipient}, a gift from {sender}',
    body: 'Hi {recipient}, {sender} made this.\n\nDigiXmas team',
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
  assert.equal(confirm.subject, '收到！12 月 19 日見！🎄');
  assert.match(confirm.html, /聖誕驚喜，已經好好收著了 🎁/);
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

test('catchup fills the day number {N} and the multi-day count {X} instead of mailing braces', () => {
  // The approved copy no longer names a missed day, so this covers the placeholder engine itself.
  const dayCopy = JSON.stringify({
    start: { zh: { ...entry, body: '嗨 {recipient}，第 {N} 天到了\n還有 {X} 份沒開\n{cta}' }, en: { ...entry, body: 'Hi {recipient}, day {N} is here\n{X} unopened\n{cta}' } },
    catchup: { zh: { ...entry, body: '嗨 {recipient}，第 {N} 天\n{cta}' }, en: { ...entry, body: 'Hi {recipient}, day {N}\n{cta}' } },
    final: { zh: { ...entry, body: '第 {N} 天\n{cta}' }, en: { ...entry, body: 'Day {N}\n{cta}' } },
    sender_unbound: { zh: { ...entry, body: '第 {N} 天\n{cta}' }, en: { ...entry, body: 'Day {N}\n{cta}' } },
  });
  const render = createReminderRenderer(dayCopy, 'https://example.test', 'local-secret', mail);
  const single = render({ code: 'abcdefghijk2', kind: 'catchup', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: 'Alice', day: 3, remaining: 1 });
  assert.match(single.text, /第 3 天/);
  assert.doesNotMatch(single.html + single.text + single.subject, /\{[A-Za-z0-9]+\}/);
  const english = render({ code: 'abcdefghijk2', kind: 'catchup', consentAt: '2026-11-24T01:00:00Z', language: 'en', recipient: 'Bob', sender: 'Alice', day: 2 });
  assert.match(english.text, /day 2/i);
  assert.doesNotMatch(english.html + english.text + english.subject, /\{[A-Za-z0-9]+\}/);
  // When several days were missed the count replaces the day number.
  const many = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'zh', recipient: '小明', sender: 'Alice', day: 5, remaining: 3 });
  assert.match(many.html, /還有 3 份沒開/);
  assert.doesNotMatch(many.html, /第 5 天/);
  assert.doesNotMatch(many.html + many.text + many.subject, /\{[A-Za-z0-9]+\}/);
});

test('every mail type renders in both languages with real names and no leftover braces', () => {
  const render = createReminderRenderer(docCopy, 'https://example.test', 'local-secret', mail);
  const kinds = ['start', 'catchup', 'final', 'sender_unbound'];
  for (const language of ['zh', 'en']) {
    for (const kind of kinds) {
      const message = render({ code: 'abcdefghijk2', kind, consentAt: '2026-11-24T01:00:00Z', language, recipient: '小明', sender: 'Alice', day: 2, remaining: 2 });
      const all = `${message.subject}\n${message.heading ?? ''}\n${message.html}\n${message.text}`;
      assert.doesNotMatch(all, /\{[A-Za-z0-9]+\}/, `${kind}/${language} left a placeholder`);
      assert.doesNotMatch(all, /undefined|\[object Object\]/, `${kind}/${language} rendered a missing value`);
    }
  }
});

test('missing names leave no braces behind, so a mail can never ship literal {recipient}', () => {
  const render = createReminderRenderer(docCopy, 'https://example.test', 'local-secret', mail);
  const message = render({ code: 'abcdefghijk2', kind: 'start', consentAt: '2026-11-24T01:00:00Z', language: 'zh' });
  assert.doesNotMatch(message.html + message.text + message.subject, /\{[A-Za-z0-9]+\}/);
  assert.match(message.html, /為你準備的聖誕驚喜，從今天起可以拆開囉/);
  assert.doesNotMatch(message.html, /undefined/);
});

test('early countdown mail uses countdown labels in both languages', () => {
  const render = createReminderRenderer(docCopy, 'https://example.test', 'local-secret', mail);
  for (const language of ['en', 'zh']) {
    for (const [kind, day, label] of [['recipient_confirm',0,'D-6'],['start',1,'D-6'],['catchup',4,'D-3'],['final',7,'D-Day']]) {
      const result = render({code:'abcdefghijk2',kind,day,early:true,language,recipient:'Mia',sender:'Sam',consentAt:'2026-12-13T01:00:00Z'});
      assert.ok(result.text.includes(label));
      assert.doesNotMatch(result.subject + result.text, /Dec(?:ember|\.)? 19|12 月 19/);
    }
  }
});
