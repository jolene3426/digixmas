import 'server-only';
import { isGiftCode } from './gift-code';
import { mediaRetained } from './media-retention';
import { isUnlockDisabled } from './polar-store';
import { mediaPath } from './submission-media';
import type { SubmissionDatabase } from './submission-store';

export async function readSenderPreview(db: SubmissionDatabase, code: string, email: string,
  sign: (path: string) => Promise<string>, now = new Date()) {
  if (!email || !isGiftCode(code)) return null;
  const rows = await db.query(`
    SELECT g.recipient_name, to_jsonb(g)->>'allow_early_start' AS flexible, d.day, d.type, c.text, c.details, m.media_id
    FROM digixmas.gifts g
    JOIN digixmas.gift_days d ON d.gift_code=g.gift_code
    JOIN digixmas.gift_content c ON c.gift_code=g.gift_code AND c.day=d.day
    LEFT JOIN digixmas.submission_media m ON m.gift_code=g.gift_code
      AND m.sender_email=g.sender_email AND c.media_url='media:' || m.media_id
      AND m.status='ready' AND m.sha256 IS NOT NULL AND m.retired_at IS NULL
      AND ((d.type='photo' AND m.kind='photo') OR (d.type='bear' AND m.kind='audio'))
    WHERE g.gift_code=$1 AND g.sender_email=$2 AND g.completed_at IS NOT NULL
    ORDER BY d.day`, [code, email]);
  if (rows.length !== 7 || rows.some((r, i) => Number(r.day) !== i + 1)
    || await isUnlockDisabled(db, code)) return null;

  const expired = !mediaRetained(now);
  const gifts = await Promise.all(rows.map(async row => {
    const details = (row.details ?? {}) as Record<string, unknown>;
    const type = row.type;
    const field = type === 'photo' ? 'photo' : type === 'bear' ? 'audio' : null;
    const id = row.media_id;
    // One unavailable object must not block the other six drawers.
    const url = field && !expired && typeof id === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(id)
      ? await sign(mediaPath(code, id)).catch(() => undefined) : undefined;
    return {
      type, text: row.text ?? '', signature: details.signature ?? '', caption: details.caption,
      frame: details.frame, paper: details.paper, dough: details.dough,
      ...(field && url ? { [field]: url } : {}),
    };
  }));
  return { recipient: rows[0].recipient_name, gifts, expired, startEarly: rows[0].flexible === "true" };
}
