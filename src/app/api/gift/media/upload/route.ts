import { auth } from '@/auth';
import { del, head } from '@vercel/blob';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { isDbConfigured, sql } from '@/lib/db';
import { MAX_AUDIO_BYTES, MAX_MEDIA_BYTES, markMediaReady, mediaPath, registerMedia } from '@/lib/submission-media';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStoreCached } from '@/lib/private-media-store';
import { inspectPrivateMedia } from '@/lib/verify-private-media';
import { mediaTokenExpiry, retireLateUpload } from '@/lib/media-retention';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!isDbConfigured() || !token || !storeId) return reply({ error: 'media-unavailable' }, 503);
  const body = await request.json().catch(() => null) as HandleUploadBody | null;
  if (!body || (body.type !== 'blob.generate-client-token' && body.type !== 'blob.upload-completed')) return reply({ error: 'invalid-body' }, 400);
  const db = sql() as unknown as SubmissionDatabase;
  try {
    const result = await handleUpload({
      token, request, body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const email = (await auth())?.user?.email;
        if (!email) throw new Error('unauthenticated');
        if (!await verifyPrivateStoreCached(storeId, token, path => head(path, { token }))) throw new Error('private-store-unavailable');
        const data = JSON.parse(clientPayload ?? 'null');
        if (!data || typeof data.code !== 'string' || typeof data.id !== 'string' || typeof data.kind !== 'string' || typeof data.contentType !== 'string' || typeof data.sha256 !== 'string' || pathname !== mediaPath(data.code, data.id)) throw new Error('invalid-body');
        const entry = await registerMedia(db, email, data.code, data.id, data.kind, data.contentType, data.sha256);
        if (!entry || entry.status !== 'pending') throw new Error('unavailable');
        const validUntil = mediaTokenExpiry(Date.now(), 5 * 60 * 1000);
        if (validUntil === null || validUntil <= Date.now()) throw new Error('unavailable');
        return { allowedContentTypes: [data.contentType], maximumSizeInBytes: data.kind === 'audio' ? MAX_AUDIO_BYTES : MAX_MEDIA_BYTES, addRandomSuffix: false, allowOverwrite: false, validUntil, tokenPayload: JSON.stringify({ code: data.code, id: data.id, kind: data.kind, sha256: data.sha256 }) };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const data = JSON.parse(tokenPayload ?? 'null');
        if (!data || typeof data.code !== 'string' || typeof data.id !== 'string' || typeof data.sha256 !== 'string' || typeof data.kind !== 'string' || blob.pathname !== mediaPath(data.code, data.id)) throw new Error('invalid-upload');
        const url = new URL(blob.url);
        if (url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com`) throw new Error('invalid-store');
        if (await retireLateUpload(db, path => del(path, { token }), data.code, data.id, new Date())) return;
        const metadata = await head(blob.pathname, { token });
        if (metadata.pathname !== blob.pathname) throw new Error('invalid-upload');
        const rejection = await inspectPrivateMedia(metadata.pathname, storeId, token, data.sha256, metadata.contentType, metadata.size, data.kind);
        // `content-rejected` is final: the file itself is unusable (wrong format
        // or longer than the limit), so retrying the same bytes cannot help.
        if (rejection === 'content-rejected') throw new Error(data.kind === 'audio' ? 'recording-too-long' : 'upload-rejected');
        if (rejection) throw new Error('invalid-upload');
        if (!await markMediaReady(db, data.code, data.id, metadata.pathname, metadata.contentType, metadata.size, data.sha256)) throw new Error('invalid-upload');
      },
    });
    return reply(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'recording-too-long') return reply({ error: 'recording-too-long' }, 422);
    if (message === 'upload-rejected') return reply({ error: 'upload-rejected' }, 422);
    if (body.type === 'blob.upload-completed') return reply({ error: 'upload-verification-failed' }, 503);
    if (message === 'unauthenticated') return reply({ error: message }, 401);
    if (message === 'private-store-unavailable') return reply({ error: 'media-unavailable' }, 503);
    return reply({ error: message === 'unavailable' ? 'media-unavailable' : 'invalid-body' }, message === 'unavailable' ? 409 : 400);
  }
}
