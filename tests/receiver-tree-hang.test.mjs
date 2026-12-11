import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  isGiftDropTarget,
  markGiftHanging,
  pointerGesture,
  restoreGiftHanging,
  saveOptimisticHang,
} from '../src/app/gift/[token]/tree-state.ts';

const tree = { left: 100, right: 300, top: 100, bottom: 420, width: 200, height: 320 };
const rect = (left, top, width = 61, height = 61) => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

test('drop uses gift centre and overlap with tolerance, not only fingertip position', () => {
  // Gift centre is just outside the tree edge but within the forgiving margin.
  assert.equal(isGiftDropTarget(rect(39, 180), tree), true);
  // A meaningful overlap counts even if the centre is farther out.
  assert.equal(isGiftDropTarget(rect(55, 180, 100, 100), tree, 0), true);
  // Clearly away from the tree still misses.
  assert.equal(isGiftDropTarget(rect(0, 500), tree), false);
});

test('tap and drag gestures are distinguished without double-handling click', () => {
  assert.equal(pointerGesture({ x: 10, y: 10 }, { x: 14, y: 15 }), 'tap');
  assert.equal(pointerGesture({ x: 10, y: 10 }, { x: 10, y: 40 }), 'drag');

  const source = readFileSync(new URL('../src/app/gift/[token]/receiver-tree.tsx', import.meta.url), 'utf8');
  assert.match(source, /gesture==="tap" \|\| canDrop/);
  assert.match(source, /suppressClickUntil\.current=Date\.now\(\)\+700/);
  assert.match(source, /event\.detail!==0 && Date\.now\(\)<suppressClickUntil\.current/);
  assert.match(source, /event\.detail===0\)hang\(\)/, 'keyboard Enter remains available');
  assert.match(source, /drop-active/);
  assert.match(source, /再拖近一點，或點一下禮物掛上/);
});

function calendar() {
  return {
    id: 'calendar-1',
    slots: Array.from({ length: 7 }, (_, index) => ({
      id: index + 1,
      progress: { openedAt: 'opened', hangingAt: index === 0 ? 'already-hung' : null },
    })),
  };
}

test('optimistic hang publishes before the save request resolves', async () => {
  const before = calendar();
  let published;
  let release;
  const saving = saveOptimisticHang({
    calendar: before,
    id: 2,
    hangingAt: 'optimistic-time',
    request: () => new Promise(resolve => { release = resolve; }),
    onOptimistic: value => { published = value; },
    onRollback: () => assert.fail('successful save must not roll back'),
  });

  assert.equal(published.slots[1].progress.hangingAt, 'optimistic-time');
  assert.equal(before.slots[1].progress.hangingAt, null, 'original calendar is not mutated');
  release();
  await saving;
});

test('failed optimistic hang restores only its exact optimistic value', async () => {
  const before = calendar();
  let current;
  await assert.rejects(saveOptimisticHang({
    calendar: before,
    id: 2,
    hangingAt: 'optimistic-time',
    request: async () => { throw new Error('save failed'); },
    onOptimistic: value => { current = value; },
    onRollback: (previous, optimisticAt) => {
      current = restoreGiftHanging(current, previous, 2, optimisticAt);
    },
  }), /save failed/);
  assert.equal(current.slots[1].progress.hangingAt, null);

  const newer = markGiftHanging(before, 2, 'server-time');
  assert.equal(
    restoreGiftHanging(newer, before, 2, 'optimistic-time').slots[1].progress.hangingAt,
    'server-time',
    'stale rollback must not overwrite newer state',
  );
});

test('hang path does not wait for a recipient refresh and checks ok:false', () => {
  const source = readFileSync(new URL('../src/app/gift/[token]/receiver.tsx', import.meta.url), 'utf8');
  const hang = source.slice(source.indexOf('async function hangGift'), source.indexOf('\n  function goToTree()'));
  assert.match(hang, /saveOptimisticHang/);
  assert.doesNotMatch(hang, /readRecipientProgress|\/api\/gift\/recipient/);
  assert.match(source, /result\?\.ok !== true/);
  // Opened-gift flow keeps its existing refresh behaviour.
  const opened = source.slice(source.indexOf('async function progress'), source.indexOf('\n  async function hangGift'));
  assert.match(opened, /\/api\/gift\/recipient/);
});
