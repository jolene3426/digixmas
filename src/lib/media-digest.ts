import 'server-only';
import { createHash } from 'node:crypto';
import { MAX_MEDIA_BYTES } from './submission-media';

/** Refuse oversized, empty or different content even if its declared MIME type matches. */
export async function verifyMediaDigest(stream: ReadableStream<Uint8Array>, expected: string, expectedSize: number, inspect?: (bytes: Uint8Array) => Promise<boolean>): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/.test(expected) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_MEDIA_BYTES) return false;
  const hash = createHash('sha256');
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > expectedSize || size > MAX_MEDIA_BYTES) { await reader.cancel(); return false; }
      hash.update(value);
      if (inspect) chunks.push(value);
    }
    if (size !== expectedSize || hash.digest('hex') !== expected) return false;
    return inspect ? await inspect(Buffer.concat(chunks)) : true;
  } finally { reader.releaseLock(); }
}
