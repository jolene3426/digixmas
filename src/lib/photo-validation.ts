import sharp from 'sharp';

/** Decode the image and reject mislabeled, corrupt or excessive-size images. */
export async function validatePhoto(bytes: Uint8Array, mimeType: string): Promise<boolean> {
  const formats: Record<string, string> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
  if (!Object.hasOwn(formats, mimeType)) return false;
  try {
    const image = sharp(bytes, { limitInputPixels: 80_000_000, failOn: 'warning' });
    const meta = await image.metadata();
    if (meta.format !== formats[mimeType] || !meta.width || !meta.height || (meta.pages ?? 1) !== 1) return false;
    await image.stats();
    return true;
  } catch { return false; }
}
