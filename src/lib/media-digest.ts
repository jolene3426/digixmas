import 'server-only';
import { createHash } from 'node:crypto';
import { MAX_MEDIA_BYTES } from './submission-media';

/** Outcome of validating an uploaded file's bytes. `null` means accepted. */
export type DigestFailure = 'invalid-input' | 'size-mismatch' | 'digest-mismatch' | 'content-rejected';

/** Refuse oversized, empty or different content even if its declared MIME type matches. */
export async function inspectMediaDigest(stream: ReadableStream<Uint8Array>, expected: string, expectedSize: number, inspect?: (bytes: Uint8Array) => Promise<boolean>): Promise<DigestFailure | null> {
  if (!/^[0-9a-f]{64}$/.test(expected) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > MAX_MEDIA_BYTES) return 'invalid-input';
  const hash = createHash('sha256');
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > expectedSize || size > MAX_MEDIA_BYTES) { await reader.cancel(); return 'size-mismatch'; }
      hash.update(value);
      if (inspect) chunks.push(value);
    }
    if (size !== expectedSize) return 'size-mismatch';
    if (hash.digest('hex') !== expected) return 'digest-mismatch';
    if (inspect && !await inspect(Buffer.concat(chunks))) return 'content-rejected';
    return null;
  } finally { reader.releaseLock(); }
}

/** Refuse oversized, empty or different content even if its declared MIME type matches. */
export async function verifyMediaDigest(stream: ReadableStream<Uint8Array>, expected: string, expectedSize: number, inspect?: (bytes: Uint8Array) => Promise<boolean>): Promise<boolean> {
  return await inspectMediaDigest(stream, expected, expectedSize, inspect) === null;
}
