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
  // One unavailable day must not hide every other authorized photo. Keep the
  // same per-day authorization checks, but report each day independently.
  const failures = days.filter((day: number) => !paths.has(day)).map((day: number) => ({ day, error: 'not-found' }));
  if (!paths.size) return reply({ error: 'not-found', items: [], failures }, 404);
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!token || !storeId || !await verifyPrivateStoreCached(storeId, token, marker => head(marker, { token }))) {
    return reply({ error: 'media-unavailable', items: [], failures: [...failures, ...[...paths.keys()].map(day => ({ day, error: 'media-unavailable' }))] }, 503);
  }
  const validUntil = mediaTokenExpiry(Date.now(), 60_000);
  if (validUntil === null || validUntil <= Date.now()) {
    return reply({ error: 'not-found', items: [], failures: days.map((day: number) => ({ day, error: 'not-found' })) }, 404);
  }
  const settled = await Promise.allSettled([...paths].map(async ([day, pathname]) => {
    const signed = await issueSignedToken({ pathname, operations: ['get'], validUntil, token });
    const { presignedUrl } = await presignUrl(signed, { operation: 'get', pathname, validUntil, access: 'private' });
    const url = new URL(presignedUrl);
    if (url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com`) throw new Error('invalid store');
    return { day, url: presignedUrl, expiresAt: new Date(validUntil).toISOString() };
  }));
  const items = [];
  for (const [index, result] of settled.entries()) {
    if (result.status === 'fulfilled') items.push(result.value);
    else failures.push({ day: [...paths.keys()][index], error: 'media-unavailable' });
  }
  items.sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day));
  failures.sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day));
  return reply({ items, failures }, items.length ? 200 : 503);
}
