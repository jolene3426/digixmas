import { isGiftCode } from './gift-code';
import { isDayOpen, isValidTimeZone } from './progress';
import { mediaPath } from './submission-media';
import { mediaRetained } from './media-retention';
import type { SubmissionDatabase } from './submission-store';

/** The recipient or sender can access media only after their respective checks. */
export async function authorizedMediaPath(db: SubmissionDatabase, code: string, day: number, email: string, now: Date): Promise<string | null> {
  if (!isGiftCode(code) || !Number.isInteger(day) || day < 1 || day > 7 || !mediaRetained(now)) return null;
  const [row] = await db.query("SELECT m.media_id, s.timezone FROM digixmas.gifts g JOIN digixmas.recipient_settings s ON s.gift_code=g.gift_code JOIN digixmas.gift_content c ON c.gift_code=g.gift_code JOIN digixmas.submission_media m ON m.gift_code=g.gift_code AND c.media_url='media:' || m.media_id WHERE g.gift_code=$1 AND (g.recipient_email=$2 OR (g.sender_email=$2 AND EXISTS (SELECT 1 FROM digixmas.opens o WHERE o.gift_code=g.gift_code AND o.day=$3 AND o.opened_date IS NOT NULL))) AND g.completed_at IS NOT NULL AND c.day=$3 AND m.status='ready' AND m.sha256 IS NOT NULL AND m.retired_at IS NULL", [code, email, day]);
  if (!row || typeof row.media_id !== 'string' || typeof row.timezone !== 'string' || !isValidTimeZone(row.timezone) || !isDayOpen(day, now, row.timezone)) return null;
  return mediaPath(code, row.media_id);
}
