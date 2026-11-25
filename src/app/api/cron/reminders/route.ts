import { dueEmails } from "@/lib/email-rules";
import { sendMail } from "@/lib/send-mail";
import { preflight, resolveMode } from "@/lib/mail-mode";
import { sql } from "@/lib/db";

/**
 * Vercel Cron 每天呼叫一次（vercel.json 30 10 * * *），用 CRON_SECRET 驗證。
 * Preview 不會自動跑 cron；要手動觸發就打這支並帶 Authorization: Bearer $CRON_SECRET。
 * ?dry=1 只列出「會寄哪些信」與預檢，不寫 email_log、不對外送。
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "未授權。" }, { status: 401 });
  }
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const rows = await sql()`select gift_code from digixmas.gifts where completed_at is not null`;
  const plan: { gift_code: string; kind: string; day?: number; mode: string; to: string[] }[] = [];
  let sent = 0;
  for (const row of rows) {
    for (const mail of await dueEmails(row.gift_code as string)) {
      const r = dry ? null : await sendMail(row.gift_code as string, mail);
      if (r?.sent) sent++;
      plan.push({ gift_code: row.gift_code as string, kind: mail.kind, day: mail.day, mode: r?.mode ?? resolveMode(), to: r?.to ?? [mail.to] });
    }
  }
  return Response.json({ dry, sent, preflight: preflight(), plan });
}
