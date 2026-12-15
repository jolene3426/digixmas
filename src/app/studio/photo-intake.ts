// Photo intake for the gift editor.
//
// iPhone photos arrive as HEIC/HEIF ("High Efficiency" camera format). Most
// browsers (Chrome, Firefox, and Safari for some 10-bit HDR variants) cannot
// decode HEIC in <img>/<canvas>, and iOS may hand the file over with an empty
// or generic MIME type. So the editor converts HEIC to JPEG on the device
// before upload. Everything downstream (preview, receiver, shared image,
// server validation) then only ever sees JPEG/PNG/WebP.

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const PHOTO_MAX_SIDE = 2048;
export const PHOTO_JPEG_QUALITY = 0.85;

export type PhotoRejection = "size" | "type" | "unreadable";

const HEIC_EXTENSIONS = /\.(heic|heif|hif)$/i;
const HEIC_MIME_TYPES = new Set(["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"]);
const OTHER_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp"]);
// The `ftyp` major brand of an ISO-BMFF container tells us if it is HEIF.
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

export type PhotoFileLike = { type?: string; name?: string; size: number };

/** True when the bytes start with an ISO-BMFF `ftyp` box naming a HEIF brand. */
export function isHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  return HEIF_BRANDS.has(brand);
}

/** MIME + extension hint used to decide whether a HEIC decoder may be needed. */
export function isHeicFile(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? "").toLowerCase();
  if (HEIC_MIME_TYPES.has(type)) return true;
  return (!type || type === "application/octet-stream") && HEIC_EXTENSIONS.test(file.name ?? "");
}

/**
 * File-level check before reading. Accepts any `image/*` type, plus the
 * HEIC cases iOS hands over with an empty or generic type (decided by name).
 * The magic-byte check happens later, after we can read the bytes.
 */
export function looksLikePhoto(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? "").toLowerCase();
  if (type.startsWith("image/")) return true;
  if (HEIC_MIME_TYPES.has(type)) return true;
  if (!type || type === "application/octet-stream") return HEIC_EXTENSIONS.test(file.name ?? "");
  return false;
}

/** Returns the rejection reason, or null when the file is acceptable. */
export function rejectPhoto(file: PhotoFileLike): PhotoRejection | null {
  if (!looksLikePhoto(file)) return "type";
  if (file.size <= 0) return "type";
  if (file.size > PHOTO_MAX_BYTES) return "size";
  return null;
}

/** Should these bytes go through the HEIC decoder instead of the browser? */
export function needsHeicDecode(file: PhotoFileLike, head: Uint8Array): boolean {
  if (isHeicBytes(head)) return true;
  // No usable magic (truncated read?) — trust the MIME/extension hint.
  return isHeicFile(file) && !OTHER_IMAGE_TYPES.has((file.type ?? "").toLowerCase());
}

type Heic2Any = (options: { blob: Blob; toType?: string; quality?: number }) => Promise<Blob | Blob[]>;

async function decodeHeic(blob: Blob): Promise<Blob> {
  const heicModule = await import("heic2any");
  const heic2any = (heicModule.default ?? heicModule) as unknown as Heic2Any;
  const converted = await heic2any({ blob, toType: "image/jpeg", quality: 0.92 });
  return Array.isArray(converted) ? converted[0] : converted;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image-decode-failed"));
    image.src = src;
  });
}

/**
 * Draw a decoded image to a canvas and re-encode as JPEG (max side 2048).
 * Browsers apply EXIF orientation when decoding (the default
 * `image-orientation: from-image`), so the pixels drawn here are already
 * upright — iPhone portrait photos do not end up sideways.
 */
export function encodeImageToJpeg(image: { naturalWidth: number; naturalHeight: number }, draw: (context: CanvasRenderingContext2D, width: number, height: number) => void): string {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas-unavailable");
  draw(context, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", PHOTO_JPEG_QUALITY);
}

async function renderPhoto(source: Blob): Promise<string> {
  const url = URL.createObjectURL(source);
  try {
    const image = await loadImage(url);
    return encodeImageToJpeg(image, (context, width, height) => {
      context.drawImage(image, 0, 0, width, height);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Prefer the browser's decoder. Load the HEIC converter only when needed.
export async function photoDataUrl(file: File): Promise<string> {
  try {
    return await renderPhoto(file);
  } catch (error) {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!needsHeicDecode(file, head)) throw error;
    return renderPhoto(await decodeHeic(file));
  }
}
