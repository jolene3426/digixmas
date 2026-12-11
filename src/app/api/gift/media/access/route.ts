import { auth } from '@/auth';
import { head, issueSignedToken, presignUrl } from '@vercel/blob';
import { isDbConfigured, sql } from '@/lib/db';
import { authorizedMediaPath } from '@/lib/media-access';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStoreCached } from '@/lib/private-media-store';
import { mediaTokenExpiry } from '@/lib/media-retention';
import type { SubmissionDatabase } from '@/lib/submission-store';
import { giftNow } from '@/lib/preview-clock';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

export async function GET(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  const query = new URL(request.url).searchParams;
  const day = Number(query.get('day'));
  const code = query.get('code') ?? '';
  const path = await authorizedMediaPath(sql() as unknown as SubmissionDatabase, code, day, email, giftNow(code));
  if (!path) return reply({ error: 'not-found' }, 404);
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!token || !storeId || !await verifyPrivateStoreCached(storeId, token, marker => head(marker, { token }))) return reply({ error: 'media-unavailable' }, 503);
  try {
    const validUntil = mediaTokenExpiry(Date.now(), 60_000);
    if (validUntil === null || validUntil <= Date.now()) return reply({ error: 'not-found' }, 404);
    const signed = await issueSignedToken({ pathname: path, operations: ['get'], validUntil, token });
    const { presignedUrl } = await presignUrl(signed, { operation: 'get', pathname: path, validUntil, access: 'private' });
    const url = new URL(presignedUrl);
    if (url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com`) throw new Error('invalid store');
    return reply({ url: presignedUrl, expiresAt: new Date(validUntil).toISOString() });
  } catch { return reply({ error: 'media-unavailable' }, 503); }
}
