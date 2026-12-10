import { auth } from '@/auth';
import { head, issueSignedToken, presignUrl } from '@vercel/blob';
import { isDbConfigured, sql } from '@/lib/db';
import { isGiftCode } from '@/lib/gift-code';
import { authorizedMediaPaths } from '@/lib/media-access';
import { mediaTokenExpiry } from '@/lib/media-retention';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStoreCached } from '@/lib/private-media-store';
import { giftNow } from '@/lib/preview-clock';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  const body = await request.json().catch(() => null);
  const code = body?.code, days = body?.days;
  if (typeof code !== 'string' || !isGiftCode(code) || !Array.isArray(days) || days.length < 1 || days.length > 7 || days.some(day => !Number.isInteger(day) || day < 1 || day > 7) || new Set(days).size !== days.length) return reply({ error: 'invalid-body' }, 400);
  const paths = await authorizedMediaPaths(sql() as unknown as SubmissionDatabase, code, days, email, giftNow(code));
  if (paths.size !== days.length) return reply({ error: 'not-found' }, 404);
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!token || !storeId || !await verifyPrivateStoreCached(storeId, token, marker => head(marker, { token }))) return reply({ error: 'media-unavailable' }, 503);
  try {
    const validUntil = mediaTokenExpiry(Date.now(), 60_000);
    if (validUntil === null || validUntil <= Date.now()) return reply({ error: 'not-found' }, 404);
    const items = await Promise.all(days.map(async (day: number) => {
      const pathname = paths.get(day)!;
      const signed = await issueSignedToken({ pathname, operations: ['get'], validUntil, token });
      const { presignedUrl } = await presignUrl(signed, { operation: 'get', pathname, validUntil, access: 'private' });
      const url = new URL(presignedUrl);
      if (url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com`) throw new Error('invalid store');
      return { day, url: presignedUrl, expiresAt: new Date(validUntil).toISOString() };
    }));
    return reply({ items });
  } catch { return reply({ error: 'media-unavailable' }, 503); }
}
