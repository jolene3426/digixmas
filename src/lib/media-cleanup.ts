import { mediaPath } from './submission-media';
import type { SubmissionDatabase } from './submission-store';

/** Failed submissions cannot commit; revisit their paths to catch late uploads. */
export async function cleanupAbandonedMedia(db: SubmissionDatabase, remove: (path: string) => Promise<void>, limit = 50) {
  await db.query("UPDATE digixmas.submissions s SET status='failed',updated_at=now() WHERE s.status='preparing' AND s.expires_at <= now() AND NOT EXISTS (SELECT 1 FROM digixmas.gifts g WHERE g.gift_code=s.gift_code)");
  const rows = await db.query("SELECT m.media_id,m.gift_code FROM digixmas.submission_media m JOIN digixmas.submissions s ON s.gift_code=m.gift_code AND s.sender_email=m.sender_email WHERE s.status='failed' AND s.expires_at < now() - interval '10 minutes' ORDER BY m.cleanup_checked_at ASC NULLS FIRST,m.created_at ASC LIMIT $1", [limit]);
  let removed = 0, errors = 0;
  for (const row of rows) {
    if (typeof row.gift_code !== 'string' || typeof row.media_id !== 'string') { errors++; continue; }
    try {
      await remove(mediaPath(row.gift_code, row.media_id));
      await db.query("UPDATE digixmas.submission_media SET cleanup_checked_at=now() WHERE gift_code=$1 AND media_id=$2", [row.gift_code, row.media_id]);
      removed++;
    } catch { errors++; }
  }
  return { checked: rows.length, removed, errors };
}
