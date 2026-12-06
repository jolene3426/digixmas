import { isGiftCode } from './gift-code';

/** Build links only from an explicitly configured origin. */
export function giftUrl(code: string, configured: string | undefined, nodeEnv: string | undefined): string | null {
  if (!isGiftCode(code) || !configured?.trim()) return null;
  try {
    const origin = new URL(configured.trim());
    if (origin.protocol !== 'https:' && !(nodeEnv !== 'production' && origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))) return null;
    if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) return null;
    return new URL(`/gift/${encodeURIComponent(code)}`, origin.origin).toString();
  } catch { return null; }
}
