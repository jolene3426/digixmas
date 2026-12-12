import { auth } from "@/auth";
import { sql } from "@/lib/db";
import { isGiftCode } from "@/lib/gift-code";
import { giftNow } from "@/lib/preview-clock";
import { isUnlockDisabled } from "@/lib/polar-store";
import { FIXED_START } from "@/lib/countdown";
import type { SubmissionDatabase } from "@/lib/submission-store";

export async function POST(request: Request) {
  const email = (await auth())?.user?.email;
  const body = await request.json().catch(() => null);
  const code = body?.giftCode;
  const missing = () => Response.json({ error: "not-found" }, { status: 404 });
  if (!email || typeof code !== "string" || !isGiftCode(code)) return missing();
  if (!["now", "christmas"].includes(body.choice)) return Response.json({ error: "invalid-choice" }, { status: 400 });
  const db = sql() as unknown as SubmissionDatabase;
  if (await isUnlockDisabled(db, code)) return missing();

  // The bound account, time zone, deadline and first-write guard are checked
  // in the same statement. The caller cannot supply a start date.
  const rows = await db.query(`
    UPDATE digixmas.recipient_settings s
    SET start_date = CASE WHEN $3 = 'now' THEN ($4::timestamptz AT TIME ZONE s.timezone)::date ELSE $5::date END
    FROM digixmas.gifts g
    WHERE s.gift_code=$1 AND g.gift_code=s.gift_code AND g.recipient_email=$2
      AND g.completed_at IS NOT NULL AND g.allow_early_start AND s.start_date IS NULL
      AND ($4::timestamptz AT TIME ZONE s.timezone)::date < $5::date
    RETURNING s.start_date::text`, [code, email, body.choice, giftNow(code).toISOString(), FIXED_START]);
  return rows.length ? Response.json({ ok: true }) : missing();
}
