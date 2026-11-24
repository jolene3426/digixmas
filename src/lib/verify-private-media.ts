import { get } from '@vercel/blob';
import { verifyMediaDigest } from './media-digest';

export async function verifyPrivateMedia(path: string, storeId: string, token: string, sha256: string, expectedType: string, expectedSize: number): Promise<boolean> {
  const result = await get(path, { access: 'private', token, useCache: false });
  if (!result || result.statusCode !== 200) return false;
  const url = new URL(result.blob.url);
  if (url.protocol !== 'https:' || url.hostname !== `${storeId}.private.blob.vercel-storage.com` || result.blob.pathname !== path || result.blob.contentType !== expectedType || result.blob.size !== expectedSize) {
    await result.stream.cancel();
    return false;
  }
  return verifyMediaDigest(result.stream, sha256, expectedSize);
}
