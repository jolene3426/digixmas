import 'server-only';
import { isGiftCode } from './gift-code';
import { isDayOpen, isValidTimeZone } from './progress';
import { mediaPath } from './submission-media';
import { mediaRetained } from './media-retention';
import { isUnlockDisabled } from './polar-store';
import type { SubmissionDatabase } from './submission-store';

/** Only the bound recipient can access unlocked media. */
export async function authorizedMediaPath(db: SubmissionDatabase, code: string, day: number, email: string, now: Date): Promise<string | null> {
  return (await authorizedMediaPaths(db, code, [day], email, now)).get(day) ?? null;
}

/** Batch authorization uses the same recipient, date, refund and retention checks. */
export async function authorizedMediaPaths(db: SubmissionDatabase, code: string, days: number[], email: string, now: Date): Promise<Map<number, string>> {
  const paths = new Map<number, string>();
  if (!isGiftCode(code) || !days.length || days.length > 7 || days.some(day => !Number.isInteger(day) || day < 1 || day > 7) || !mediaRetained(now)) return paths;
  if (await isUnlockDisabled(db, code)) return paths;
  const rows = await db.query("SELECT c.day, m.media_id, s.timezone, to_jsonb(s)->>'start_date' AS start_date FROM digixmas.gifts g JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code JOIN digixmas.gift_content c ON c.gift_code=g.gift_code JOIN digixmas.submission_media m ON m.gift_code=g.gift_code AND c.media_url='media:' || m.media_id WHERE g.gift_code=$1 AND g.recipient_email=$2 AND g.completed_at IS NOT NULL AND c.day=ANY($3::int[]) AND m.status='ready' AND m.sha256 IS NOT NULL AND m.retired_at IS NULL", [code, email, days]);
  for (const row of rows) {
    const day = Number(row.day);
    if (typeof row.media_id === 'string' && typeof row.timezone === 'string' && isValidTimeZone(row.timezone) && isDayOpen(day, now, row.timezone, typeof row.start_date === 'string' ? row.start_date : undefined)) paths.set(day, mediaPath(code, row.media_id));
  }
  return paths;
}
