import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openTestStore } from './support/calendar-test-store.mjs';

test('isolated SQLite persists seven gifts and sender reset clears only binding and progress', () => {
  const dir = mkdtempSync(join(tmpdir(), 'digixmas-test-'));
  const path = join(dir, 'synthetic.sqlite');
  let db;
  try {
    db = openTestStore(path);
    const gifts = Array.from({length: 7}, (_, i) => ({day: 19 + i, content: JSON.stringify({type: i === 0 ? 'letter' : 'snow', value: `sample-${i}`})}));
    db.create('sample-calendar', 'sender-A', gifts);
    db.bind('sample-calendar', 'recipient-A');
    const beforeMidnight = new Date('2026-12-18T15:59:59Z');
    const afterMidnight = new Date('2026-12-18T16:00:00Z');
    assert.throws(() => db.readGift('sample-calendar', 'recipient-A', 19, beforeMidnight, 'Asia/Shanghai'), /Not available/);
    assert.throws(() => db.readGift('sample-calendar', 'other-recipient', 19, afterMidnight, 'Asia/Shanghai'), /Access denied/);
    assert.equal(db.readGift('sample-calendar', 'recipient-A', 19, afterMidnight, 'Asia/Shanghai'), gifts[0].content);
    assert.throws(() => db.readGift('sample-calendar', 'recipient-A', 20, afterMidnight, 'Asia/Shanghai'), /Not available/);
    assert.throws(() => db.record('sample-calendar', 'recipient-A', 20, afterMidnight, 'Asia/Shanghai'), /Not available/);
    db.record('sample-calendar', 'recipient-A', 19, afterMidnight, 'Asia/Shanghai', true);
    db.record('sample-calendar', 'recipient-A', 19, afterMidnight, 'Asia/Shanghai');
    assert.throws(() => db.reset('sample-calendar', 'other-sender'), /Access denied/);
    assert.equal(db.inspect('sample-calendar').progress.length, 1);
    db.close(); db = openTestStore(path);
    assert.deepEqual(db.inspect('sample-calendar').gifts.map(g => ({...g})), gifts);
    db.reset('sample-calendar', 'sender-A');
    const after = db.inspect('sample-calendar');
    assert.equal(after.calendar.recipient, null);
    assert.deepEqual(after.progress, []);
    assert.deepEqual(after.gifts.map(g => ({...g})), gifts);
    assert.throws(() => db.record('sample-calendar', 'recipient-A', 20, afterMidnight, 'Asia/Shanghai'), /Access denied/);
    db.bind('sample-calendar', 'recipient-B');
    db.record('sample-calendar', 'recipient-B', 19, afterMidnight, 'Asia/Shanghai');
    assert.equal(db.inspect('sample-calendar').progress[0].opened, 1);
  } finally { db?.close(); rmSync(dir, {recursive: true, force: true}); }
});

test('rejects missing, duplicate and reordered calendar dates', () => {
  const db = openTestStore(':memory:');
  try {
    const gifts = Array.from({length: 7}, (_, i) => ({day: 19 + i, content: 'sample'}));
    assert.throws(() => db.create('a', 'sender', gifts.slice(1)), /Invalid/);
    assert.throws(() => db.create('b', 'sender', gifts.map((g, i) => i === 1 ? gifts[0] : g)), /Invalid/);
    assert.equal(db.inspect('b').calendar, undefined);
  } finally { db.close(); }
});
