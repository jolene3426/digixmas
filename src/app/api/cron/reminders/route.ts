import { dueEmails, takePendingRetries, type Mail, type MailKind } from "@/lib/email-rules";
import { sendMail } from "@/lib/send-mail";
import { preflight, resolveMode } from "@/lib/mail-mode";
import { sql } from "@/lib/db";
import { getGift } from "@/lib/gift-store";

/**
 * Vercel Cron 每天呼叫一次（vercel.json 30 10 * * *），用 CRON_SECRET 驗證。
 * Preview 不會自動跑 cron；要手動觸發就打這支並帶 Authorization: Bearer $CRON_SECRET。
 * ?dry=1 只列出「會寄哪些信」與預檢，不寫 email_log、不對外送。
 *
 * 執行順序很重要：先接手上一輪留下來的 pending 重送，再排新信。
 * 反過來的話，新信迴圈可能先寄出同一封，pending 那筆就永遠對不上。
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "未授權。" }, { status: 401 });
  }
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const rows = await sql()`select gift_code from digixmas.gifts where completed_at is not null`;
  const plan: { gift_code: string; kind: string; day?: number; mode: string; to: string[]; retry?: boolean }[] = [];
  let sent = 0;
  let pending = 0;

  if (!dry) {
    // 1. 重送上一輪結果不明的 pending：沿用原本那把 idempotencyKey，不產生新 key。
    //    超過 24 小時或已 3 次的，takePendingRetries() 會直接收成 failed 不回傳。
    for (const row of await takePendingRetries()) {
      const gift = await getGift(row.gift_code);
      if (!gift) continue;
      const to =
        row.audience === "recipient" ? gift.recipient_email : gift.sender_email;
      if (!to) continue;
      // 收件人若在這期間退訂，就不再重送；把 pending 收成 failed 並留原因。
      if (row.audience === "recipient") {
        const s = await sql()`select email_consent, revoked_at from digixmas.recipient_settings where gift_code = ${row.gift_code}`;
        if (!s[0]?.email_consent || s[0]?.revoked_at) {
          await sql()`
            update digixmas.email_log
            set status = 'failed', ok = false, updated_at = now(),
                error = coalesce(error || ' / ', '') || '收件人已退訂，不再重送'
            where id = ${row.id} and status = 'pending'`;
          continue;
        }
      }
      const mail: Mail = { kind: row.kind as MailKind, audience: row.audience, day: row.day ?? undefined, to };
      const r = await sendMail(row.gift_code, mail, { retry: true });
      if (r.sent) sent++;
      if (r.pending) pending++;
      plan.push({ gift_code: row.gift_code, kind: row.kind, day: row.day ?? undefined, mode: r.mode, to: r.to, retry: true });
    }

    // 2. 再排這一輪的新信。dueEmails 已把 pending 視為「處理中」，不會在這裡又長出一份。
    for (const row of rows) {
      for (const mail of await dueEmails(row.gift_code as string)) {
        const r = await sendMail(row.gift_code as string, mail);
        if (r.sent) sent++;
        if (r.pending) pending++;
        plan.push({ gift_code: row.gift_code as string, kind: mail.kind, day: mail.day, mode: r.mode, to: r.to });
      }
    }
  } else {
    for (const row of rows) {
      for (const mail of await dueEmails(row.gift_code as string)) {
        plan.push({ gift_code: row.gift_code as string, kind: mail.kind, day: mail.day, mode: resolveMode(), to: [mail.to] });
      }
    }
  }

  return Response.json({ dry, sent, pending, preflight: preflight(), plan });
}
