import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tsx = readFileSync(new URL('../src/app/studio/sender-share.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/app/studio/sender-share.css', import.meta.url), 'utf8');

test('wrap confirmation shows a spinner and wrapping label while sending', () => {
  assert.match(tsx, /aria-busy=\{sending\}/);
  assert.match(tsx, /<StitchedButton standalone disabled=\{sending\} onClick=\{onConfirm\}>/);
  assert.match(tsx, /sending\s*\? <><i className="wrap-spinner" aria-hidden="true" \/>\{w\("打包中…", "Wrapping…"\)\}<\/>/);
  // Idle and retry labels are unchanged.
  assert.match(tsx, /w\("確認打包", "Confirm & wrap"\)/);
  assert.match(tsx, /w\("重試送出", "Try again"\)/);
});

test('wrap spinner keeps a stable button size and honors reduced motion', () => {
  // All label states share one grid cell, reserving the widest width.
  assert.match(css, /\.wrap-submit-label \{ display: grid; \}/);
  assert.match(css, /\.wrap-submit-label > span \{[^}]*grid-area: 1 \/ 1;[^}]*visibility: hidden;/);
  assert.match(css, /\.wrap-submit-label > \.wrap-submit-current \{ visibility: visible; \}/);
  assert.match(css, /\.wrap-spinner \{[^}]*animation: wrap-spinner 800ms linear infinite;/);
  assert.match(css, /@keyframes wrap-spinner \{ to \{ transform: rotate\(360deg\); \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.wrap-spinner \{ animation: none; \}/);
  // Approved cherry-red wrap CTA is untouched.
  assert.match(css, /\.studio \.v15-wrap button\.v15-standalone \{ background: #a12f2b; \}/);
});
