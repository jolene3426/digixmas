import { dueEmails } from "@/lib/email-rules";
import { sendMail } from "@/lib/send-mail";
import { sql } from "@/lib/db";

// Vercel Cron 每天呼叫一次。帶 CRON_SECRET 驗證。
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "未授權。" }, { status: 401 });
  }
  const rows = await sql()`select gift_code from digixmas.gifts where completed_at is not null`;
  let sent = 0;
  for (const row of rows) {
    for (const mail of await dueEmails(row.gift_code as string)) {
      if ((await sendMail(row.gift_code as string, mail)).sent) sent++;
    }
  }
  return Response.json({ sent });
}
