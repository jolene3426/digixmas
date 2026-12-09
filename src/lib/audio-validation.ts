import { parseBuffer } from 'music-metadata';

/** Reject unreadable, missing-duration or over-duration recordings. */
export async function validateRecording(bytes: Uint8Array, mimeType: string): Promise<boolean> {
  const containers: Record<string, string[]> = {
    'audio/wav': ['WAVE'], 'audio/mp4': ['MPEG-4', 'M4A', 'isom', 'mp41', 'mp42'], 'audio/ogg': ['Ogg'], 'audio/webm': ['EBML', 'Matroska', 'WebM'],
  };
  if (!Object.hasOwn(containers, mimeType)) return false;
  try {
    const { format } = await parseBuffer(bytes, { mimeType }, { duration: true });
    const duration = format.duration;
    // The recorder stops at 5500ms, but encoded containers add padding: an
    // iPhone AAC recording capped at 5s parses as ~5.056s. Allow 5.6s so a
    // legitimate five-second take always passes while a six-second one fails.
    const maxDuration = mimeType === 'audio/wav' ? 5 : 5.6;
    return format.hasAudio === true && format.hasVideo !== true && typeof format.container === 'string' && containers[mimeType].some(name => format.container!.includes(name)) && typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && duration <= maxDuration;
  } catch { return false; }
}
