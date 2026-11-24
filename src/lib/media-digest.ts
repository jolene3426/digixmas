import { createHash } from 'node:crypto';
import { MAX_MEDIA_BYTES } from './submission-media';

/** Refuse oversized, empty or different content even if its declared MIME type matches. */
export async function verifyMediaDigest(stream: ReadableStream<Uint8Array>, expected: string, expectedSize: number): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(expected) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_MEDIA_BYTES) return false;
  const hash = createHash('sha256');
  const reader = stream.getReader();
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > expectedSize || size > MAX_MEDIA_BYTES) { await reader.cancel(); return false; }
      hash.update(value);
    }
    return size === expectedSize && hash.digest('hex') === expected;
  } finally { reader.releaseLock(); }
}
