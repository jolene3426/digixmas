import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('knock effect is not paused by a short start deadline', () => {
  const landing = read('src/app/sender-landing/sender-landing.tsx');
  assert.doesNotMatch(landing, /soundStartBudgetMs/);
  assert.match(landing, /animateKnock\(\);\s+void sound\.play\(\)/);
  assert.match(landing, /src="\/audio\/sfx-door-knock-boost\.flac" preload="auto"/);
});

test('sender preview house and tree use optimized images and stay mounted', () => {
  const preview = read('src/app/studio/sender-preview.tsx');
  assert.match(preview, /<Image src="\/v14\/final-art\/house-closed\.webp"[^>]*sizes="88vw" preload/);
  assert.match(preview, /<div className="s06-tree" hidden=\{view !== "tree"\}>/);
  assert.match(preview, /<Image src=\{`\$\{art\}\/tree\.png`\}[\s\S]*?loading="eager"/);
});

test('receiver preloads tree artwork before switching to the tree', () => {
  const receiver = read('src/app/gift/[token]/receiver.tsx');
  assert.match(receiver, /const treeImage = new Image\(\);\s+treeImage\.src = treeAsset;/);
  const tree = read('src/app/gift/[token]/receiver-tree.tsx');
  assert.match(tree, /<img src=\{treeAsset\} alt="" fetchPriority="high"/);
});

test('coffee button is centered solid red with white text', () => {
  const css = read('src/app/studio/sender-share.css');
  const button = css.match(/\.share-coffee-button \{([^}]*)\}/)[1];
  assert.match(button, /display: inline-flex/);
  assert.match(button, /align-items: center/);
  assert.match(button, /justify-content: center/);
  assert.match(button, /background: #a12f2b/);
  assert.match(button, /color: #fff/);
  const share = read('src/app/studio/sender-share.tsx');
  assert.match(share, /href="https:\/\/ko-fi\.com\/digixmas"/);
});
