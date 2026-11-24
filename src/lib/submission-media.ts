import type { SubmissionDatabase } from './submission-store';
import { isGiftCode } from './gift-code';

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const mediaTypes = {
  photo: ['image/jpeg', 'image/png', 'image/webp'],
  audio: ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'],
} as const;
type Kind = keyof typeof mediaTypes;

export function mediaPath(code: string, id: string): string {
  return `digixmas/${code}/${id}`;
}

export async function readMedia(db: SubmissionDatabase, owner: string, code: string, id: string) {
  if (!isGiftCode(code) || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) return null;
  const [row] = await db.query("SELECT m.status, m.content_type, m.size_bytes FROM digixmas.submission_media m JOIN digixmas.submissions s ON s.gift_code=m.gift_code WHERE m.media_id=$1 AND m.gift_code=$2 AND m.sender_email=$3 AND s.sender_email=$3 AND s.status='preparing' AND s.expires_at > now()", [id, code, owner]);
  return row ? { mediaId: id, status: String(row.status), contentType: String(row.content_type), size: row.size_bytes === null ? null : Number(row.size_bytes) } : null;
}

/** Repeating the same upload registration cannot change its owner, type or parent. */
export async function registerMedia(db: SubmissionDatabase, owner: string, code: string, id: string, kind: string, contentType: string) {
  if (!isGiftCode(code) || !/^[A-Za-z0-9_-]{16,128}$/.test(id) || !Object.hasOwn(mediaTypes, kind) || !(mediaTypes[kind as Kind] as readonly string[]).includes(contentType)) return null;
  await db.query("INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status) SELECT $1,$2,$3,$4,$5,'pending' FROM digixmas.submissions WHERE gift_code=$2 AND sender_email=$3 AND status='preparing' AND expires_at > now() ON CONFLICT (media_id) DO NOTHING", [id, code, owner, kind, contentType]);
  const rows = await db.query("SELECT m.status FROM digixmas.submission_media m JOIN digixmas.submissions s ON s.gift_code=m.gift_code WHERE m.media_id=$1 AND m.gift_code=$2 AND m.sender_email=$3 AND m.kind=$4 AND m.content_type=$5 AND s.sender_email=$3 AND s.status='preparing' AND s.expires_at > now()", [id, code, owner, kind, contentType]);
  return rows[0] ? { mediaId: id, status: String(rows[0].status), path: mediaPath(code, id) } : null;
}

/** Called only after trusted storage confirms the exact object and metadata. */
export async function markMediaReady(db: SubmissionDatabase, code: string, id: string, path: string, contentType: string, size: number): Promise<boolean> {
  if (!isGiftCode(code) || !/^[A-Za-z0-9_-]{16,128}$/.test(id) || path !== mediaPath(code, id) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_MEDIA_BYTES) return false;
  const results = await db.transaction(tx => [
    tx.query("SELECT gift_code FROM digixmas.submissions WHERE gift_code=$1 FOR UPDATE", [code]),
    tx.query("UPDATE digixmas.submission_media m SET status='ready',size_bytes=$1,updated_at=now() FROM digixmas.submissions s WHERE m.media_id=$2 AND m.gift_code=$3 AND m.content_type=$4 AND s.gift_code=m.gift_code AND s.sender_email=m.sender_email AND s.status='preparing' AND s.expires_at > now() AND (m.status='pending' OR (m.status='ready' AND m.size_bytes=$1)) RETURNING m.media_id", [size, id, code, contentType]),
  ]);
  return Array.isArray(results) && Array.isArray(results[1]) && results[1].length === 1;
}
