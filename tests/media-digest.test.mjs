import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyMediaDigest } from '../src/lib/media-digest.ts';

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
