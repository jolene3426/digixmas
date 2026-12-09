import { del, head } from '@vercel/blob';
import { isDbConfigured, sql } from '@/lib/db';
import { retireManagedMedia } from '@/lib/media-retention';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStore } from '@/lib/private-media-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  const token = privateBlobToken();
  const storeId = normalizePrivateStoreId(process.env.DIGIXMAS_PRIVATE_BLOB_STORE_ID);
  if (!isDbConfigured() || !token || !storeId || !await verifyPrivateStore(storeId, path => head(path, { token }))) return Response.json({ error: 'media-unavailable' }, { status: 503 });
  const result = await retireManagedMedia(sql() as unknown as SubmissionDatabase, path => del(path, { token }), new Date());
  return Response.json(result, { status: result.errors ? 503 : 200, headers: { 'Cache-Control': 'no-store' } });
}
