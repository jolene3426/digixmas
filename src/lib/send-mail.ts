
import { logEmail, type Mail } from "./email-rules";

const RESEND = "https://api.resend.com/emails";
const from = process.env.RESEND_FROM ?? "DigiXmas <hello@digixmas.com>";
const subject: Record<Mail["kind"], string> = {
  sender_done: "你的七日禮物做好了",
  sender_unbound: "提醒：你的禮物還沒有人領取",
  day_open: "今天可以打開一份禮物",
  makeup_open: "昨天那份還在等你",
  final_day: "聖誕節快樂，最後一份禮物",
};

/**
 * 寄一封信並寫 email_log。沒有 RESEND_API_KEY 時只記 ok=false，
 * 讓排程仍能算出「該寄而沒寄」，不會靜默跳過。
 */
export async function sendMail(code: string, mail: Mail): Promise<{ sent: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) { await logEmail(code, mail, false); return { sent: false, error: "缺少 RESEND_API_KEY" }; }
  const body = mailBody(code, mail);
  const response = await fetch(RESEND, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: mail.to, subject: subject[mail.kind], html: body }),
  });
  await logEmail(code, mail, response.ok);
  return response.ok ? { sent: true } : { sent: false, error: `Resend ${response.status}` };
}

function mailBody(code: string, mail: Mail): string {
  const link = `${process.env.APP_URL ?? "https://digixmas.com"}/gift/${code}?from=email`;
  const line = mail.kind === "sender_unbound" ? "你的禮物還沒有人領取，把連結傳給對方吧。" : "點這裡打開。";
  return `<p>${line}</p><p><a href="${link}">${link}</a></p>`;
}
