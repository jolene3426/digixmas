import { parseBuffer } from 'music-metadata';

/** Reject unreadable, missing-duration or over-five-second recordings. */
export async function validateRecording(bytes: Uint8Array, mimeType: string): Promise<boolean> {
  const containers: Record<string, string[]> = {
    'audio/wav': ['WAVE'], 'audio/mp4': ['MPEG-4', 'M4A', 'isom', 'mp41', 'mp42'], 'audio/ogg': ['Ogg'], 'audio/webm': ['EBML', 'Matroska', 'WebM'],
  };
  if (!Object.hasOwn(containers, mimeType)) return false;
  try {
    const { format } = await parseBuffer(bytes, { mimeType }, { duration: true });
    const duration = format.duration;
    // Codec padding can add a few milliseconds to a five-second recording.
    const maxDuration = mimeType === 'audio/wav' ? 5 : 5.05;
    return format.hasAudio === true && format.hasVideo !== true && typeof format.container === 'string' && containers[mimeType].some(name => format.container!.includes(name)) && typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && duration <= maxDuration;
  } catch { return false; }
}
