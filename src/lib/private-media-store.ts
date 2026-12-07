import 'server-only';
const MARKER = 'digixmas-private-store-check';
type Metadata = { pathname: string; url: string };

/** Vercel can provision its standard token name for an isolated store. */
export function privateBlobToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.DIGIXMAS_PRIVATE_BLOB_TOKEN || env.BLOB_READ_WRITE_TOKEN || undefined;
}

/** A known marker must belong to the configured private store before any token is issued. */
export async function verifyPrivateStore(storeId: string, lookup: (path: string) => Promise<Metadata>): Promise<boolean> {
  if (!/^[a-z0-9]+$/.test(storeId)) return false;
  try {
    const marker = await lookup(MARKER);
    const url = new URL(marker.url);
    return marker.pathname === MARKER && url.protocol === 'https:' && url.hostname === `${storeId}.private.blob.vercel-storage.com`;
  } catch { return false; }
}
