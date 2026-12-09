import { auth } from '@/auth';
import { BlobNotFoundError, head } from '@vercel/blob';
import { isDbConfigured, sql } from '@/lib/db';
import { markMediaReady, mediaPath, readMedia } from '@/lib/submission-media';
import { inspectPrivateMedia } from '@/lib/verify-private-media';
import { normalizePrivateStoreId, privateBlobToken } from '@/lib/private-media-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  const query = new URL(request.url).searchParams;
  const code = query.get('code') ?? '', id = query.get('id') ?? '';
  const db = sql() as unknown as SubmissionDatabase;
  let entry = await readMedia(db, email, code, id);
  if (!entry) return reply({ error: 'not-found' }, 404);
  if (entry.status === 'pending') {
    const token = privateBlobToken();
    const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
    if (!token || !storeId) return reply({ error: 'media-unavailable' }, 503);
    try {
      const path = mediaPath(code, id);
      const metadata = await head(path, { token });
      const url = new URL(metadata.url);
      if (!entry.sha256 || url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com` || metadata.pathname !== path) return reply({ error: 'upload-verification-failed' }, 422);
      const rejection = await inspectPrivateMedia(path, storeId, token, entry.sha256, metadata.contentType, metadata.size, entry.kind);
      // A rejected file (wrong format, or audio longer than allowed) will never
      // become ready: say so instead of asking the client to retry a 5xx.
      if (rejection) return reply({ error: rejection === 'content-rejected' && entry.kind === 'audio' ? 'recording-too-long' : 'upload-rejected', reason: rejection }, 422);
      if (!await markMediaReady(db, code, id, path, metadata.contentType, metadata.size, entry.sha256)) return reply({ error: 'media-unavailable' }, 503);
      entry = await readMedia(db, email, code, id);
    } catch (error) {
      if (!(error instanceof BlobNotFoundError)) return reply({ error: 'media-unavailable' }, 503);
    }
  }
  if (!entry) return reply({ error: 'not-found' }, 404);
  return reply({ mediaId: entry.mediaId, status: entry.status, contentType: entry.contentType, size: entry.size });
}
