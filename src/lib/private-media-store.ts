import 'server-only';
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
