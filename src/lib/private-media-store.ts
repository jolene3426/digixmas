import 'server-only';
import { createHash } from 'node:crypto';
const MARKER = 'digixmas-private-store-check';
type Metadata = { pathname: string; url: string };

/** Vercel can provision its standard token name for an isolated store. */
export function privateBlobToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.DIGIXMAS_PRIVATE_BLOB_TOKEN || env.DIGIXMAS_PRIVATE_BLOB_READ_WRITE_TOKEN || env.BLOB_READ_WRITE_TOKEN || undefined;
}

/** Vercel managed store IDs look like store_AbC123; Blob hosts use abc123. */
export function normalizePrivateStoreId(storeId: string | undefined): string | undefined {
  const normalized = storeId?.trim().replace(/^store_/i, '').toLowerCase();
  return normalized && /^[a-z0-9]+$/.test(normalized) ? normalized : undefined;
}

/** A known marker must belong to the configured private store before any token is issued. */
export async function verifyPrivateStore(rawStoreId: string, lookup: (path: string) => Promise<Metadata>): Promise<boolean> {
  const storeId = normalizePrivateStoreId(rawStoreId);
  if (!storeId) return false;
  try {
    const marker = await lookup(MARKER);
    const url = new URL(marker.url);
    return marker.pathname === MARKER && url.protocol === 'https:' && url.hostname === `${storeId}.private.blob.vercel-storage.com`;
  } catch { return false; }
}

const verified = new Map<string, { until: number; pending: Promise<boolean> }>();

/** Cache successful checks briefly; token rotation and failed checks never reuse approval. */
export async function verifyPrivateStoreCached(storeId: string, token: string, lookup: (path: string) => Promise<Metadata>): Promise<boolean> {
  const normalized = normalizePrivateStoreId(storeId);
  if (!normalized || !token) return false;
  const key = `${normalized}:${createHash('sha256').update(token).digest('hex')}`;
  const cached = verified.get(key);
  if (cached && cached.until > Date.now()) return cached.pending;
  const pending = verifyPrivateStore(normalized, lookup);
  const item = { until: Date.now() + 30_000, pending };
  verified.set(key, item);
  if (!await pending && verified.get(key) === item) verified.delete(key);
  return pending;
}
