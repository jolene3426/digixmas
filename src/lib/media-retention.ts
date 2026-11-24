import { mediaPath } from './submission-media';
import type { SubmissionDatabase } from './submission-store';

// 2027-02-01 00:00 in Taiwan (UTC+08:00), as confirmed by Jolene.
export const MEDIA_RETENTION_END = Date.parse('2027-01-31T16:00:00.000Z');
export const mediaRetained = (now: Date) => Number.isFinite(now.getTime()) && now.getTime() < MEDIA_RETENTION_END;
export const mediaTokenExpiry = (nowMs: number, ttlMs: number) => Number.isFinite(nowMs) && Number.isFinite(ttlMs) && ttlMs > 0 && nowMs < MEDIA_RETENTION_END ? Math.min(nowMs + ttlMs, MEDIA_RETENTION_END) : null;

/** An authenticated late callback must remove its object instead of making it available. */
export async function retireLateUpload(db: SubmissionDatabase, remove: (path: string) => Promise<void>, code: string, id: string, now: Date): Promise<boolean> {
  if (mediaRetained(now)) return false;
  if (!Number.isFinite(now.getTime()) || !/^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/.test(code) || !/^[A-Za-z0-9_-]{16,128}$/.test(id)) throw new Error('invalid media');
  await remove(mediaPath(code, id));
  await db.query('UPDATE digixmas.submission_media SET retired_at=COALESCE(retired_at,$1),cleanup_checked_at=now() WHERE gift_code=$2 AND media_id=$3', [now.toISOString(), code, id]);
  return true;
}

/** Remove managed media at the deadline; failed deletes remain eligible on a later pass. */
export async function retireManagedMedia(db: SubmissionDatabase, remove: (path: string) => Promise<void>, now: Date, limit = 50) {
  if (!Number.isFinite(now.getTime())) throw new Error('invalid time');
  if (mediaRetained(now)) return { checked: 0, removed: 0, errors: 0 };
  const rows = await db.query("SELECT m.gift_code,m.media_id FROM digixmas.submission_media m WHERE m.retired_at IS NULL ORDER BY m.cleanup_checked_at ASC NULLS FIRST,m.created_at ASC LIMIT $1", [limit]);
  let removed = 0, errors = 0;
  for (const row of rows) {
    if (typeof row.gift_code !== 'string' || typeof row.media_id !== 'string') { errors++; continue; }
    try {
      await remove(mediaPath(row.gift_code, row.media_id));
      await db.query('UPDATE digixmas.submission_media SET retired_at=$1,cleanup_checked_at=now() WHERE gift_code=$2 AND media_id=$3 AND retired_at IS NULL', [now.toISOString(), row.gift_code, row.media_id]);
      removed++;
    } catch {
      errors++;
      await db.query('UPDATE digixmas.submission_media SET cleanup_checked_at=now() WHERE gift_code=$1 AND media_id=$2 AND retired_at IS NULL', [row.gift_code, row.media_id]);
    }
  }
  return { checked: rows.length, removed, errors };
}
