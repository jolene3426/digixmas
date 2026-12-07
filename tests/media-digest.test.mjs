import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inspectMediaDigest, verifyMediaDigest } from '../src/lib/media-digest.ts';

const stream = bytes => new Blob([bytes]).stream();
test('media digest requires the exact streamed bytes and length', async () => {
  const bytes = new Uint8Array(10 * 1024 * 1024).fill(42);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(await verifyMediaDigest(stream(bytes), digest, bytes.length), true);
  bytes[100] = 43;
  assert.equal(await verifyMediaDigest(stream(bytes), digest, bytes.length), false);
  assert.equal(await verifyMediaDigest(stream(bytes), digest, bytes.length - 1), false);
  assert.equal(await verifyMediaDigest(stream(bytes), digest, bytes.length + 1), false);
  assert.equal(await verifyMediaDigest(stream(bytes), 'bad', bytes.length), false);
  assert.equal(await verifyMediaDigest(stream(bytes), createHash('sha256').update(bytes).digest('hex'), bytes.length, async () => false), false);
});

test('media digest reports which check refused the file', async () => {
  const bytes = new Uint8Array(64).fill(7);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(await inspectMediaDigest(stream(bytes), digest, bytes.length), null);
  assert.equal(await inspectMediaDigest(stream(bytes), 'nope', bytes.length), 'invalid-input');
  assert.equal(await inspectMediaDigest(stream(bytes), digest, 0), 'invalid-input');
  assert.equal(await inspectMediaDigest(stream(bytes), digest, bytes.length + 1), 'size-mismatch');
  assert.equal(await inspectMediaDigest(stream(bytes), digest, bytes.length - 1), 'size-mismatch');
  assert.equal(await inspectMediaDigest(stream(bytes), 'a'.repeat(64), bytes.length), 'digest-mismatch');
  // Format inspection failing (e.g. a recording that is too long) is reported
  // separately so the UI can ask the sender to re-record rather than retry.
  assert.equal(await inspectMediaDigest(stream(bytes), digest, bytes.length, async () => false), 'content-rejected');
});
