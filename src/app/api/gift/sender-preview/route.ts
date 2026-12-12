import { head, issueSignedToken, presignUrl } from '@vercel/blob';
import { auth } from '@/auth';
import { sql } from '@/lib/db';
import { mediaTokenExpiry } from '@/lib/media-retention';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStoreCached } from '@/lib/private-media-store';
import { readSenderPreview } from '@/lib/sender-preview';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
});

async function sign(pathname: string) {
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!token || !storeId || !await verifyPrivateStoreCached(storeId, token, marker => head(marker, { token }))) {
    throw new Error('media-unavailable');
  }
  const validUntil = mediaTokenExpiry(Date.now(), 60_000);
  if (!validUntil || validUntil <= Date.now()) throw new Error('media-expired');
  const signed = await issueSignedToken({ pathname, operations: ['get'], validUntil, token });
  const { presignedUrl } = await presignUrl(signed, { operation: 'get', pathname, validUntil, access: 'private' });
  const url = new URL(presignedUrl);
  if (url.origin !== `https://${storeId}.private.blob.vercel-storage.com`) throw new Error('invalid-store');
  return presignedUrl;
}

export async function GET(request: Request) {
  const missing = () => reply({ error: 'not-found' }, 404);
  const email = (await auth())?.user?.email;
  if (!email) return missing();
  const code = new URL(request.url).searchParams.get('code') ?? '';
  try {
    const preview = await readSenderPreview(sql() as unknown as SubmissionDatabase, code, email, sign);
    return preview ? reply(preview) : missing();
  } catch {
    return reply({ error: 'unavailable' }, 503);
  }
}
