/**
 * 寄一封信：先過 mail-mode.decide()，再依模式決定真的呼叫 Resend 或只寫紀錄。
 * 回傳值裡不帶任何金鑰。
 */
import { Resend } from "resend";
import { logEmail, type Mail } from "./email-rules";
import { decide, preflight, REPLY_TO, sandboxAddress } from "./mail-mode";
import { renderMail } from "./mail-templates";
import { getGift } from "./gift-store";
import { getSettings } from "./recipient-settings";
import { unsubscribeToken } from "./unsubscribe-token";

export type SendResult = { sent: boolean; mode: string; to: string[]; error?: string; blocked?: string };

const appUrl = () => (process.env.APP_URL ?? "https://digi-xmas.com").replace(/\/+$/, "");

/** 同一封信（gift_code + kind + day）只送一次；Resend 端也用 idempotencyKey 擋重複。 */
const mailKey = (code: string, mail: Mail) => `${code}-${mail.kind}-${mail.day ?? 0}`;

export async function sendMail(code: string, mail: Mail): Promise<SendResult> {
  const decision = decide(mail.to);
  if ("blocked" in decision) {
    await logEmail(code, mail, { ok: false, mode: decision.mode, to: decision.to, error: decision.blocked });
    return { sent: false, mode: decision.mode, to: decision.to, blocked: decision.blocked };
  }

  // sandbox 一律把收件人改寫成 Resend 測試信箱，避免誤寄真人。
  const to = decision.mode === "sandbox" ? decision.to.map(() => sandboxAddress(mailKey(code, mail))) : decision.to;
  const unsubscribeUrl = mail.audience === "recipient" ? `${appUrl()}/unsubscribe?code=${code}&token=${unsubscribeToken(code)}` : undefined;

  if (decision.mode === "log") {
    await logEmail(code, mail, { ok: true, mode: "log", to: decision.to, toActual: to.length ? to : decision.to, providerId: null });
    return { sent: false, mode: "log", to: decision.to };
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    await logEmail(code, mail, { ok: false, mode: decision.mode, to: decision.to, toActual: to, error: "RESEND_API_KEY 名稱不存在" });
    return { sent: false, mode: decision.mode, to, error: "RESEND_API_KEY 名稱不存在" };
  }

  const [gift, settings] = await Promise.all([getGift(code), getSettings(code)]);
  const lang = (settings?.timezone ?? "").match(/^Asia\/(Taipei|Tokyo|Shanghai|Hong_Kong)/) || !settings?.timezone ? "zh" : "en";
  const body = renderMail(mail, lang, {
    giftLink: `${appUrl()}/gift/${code}?from=email`,
    unsubscribeUrl,
    recipientName: gift?.recipient_name ?? undefined,
  });

  const { data, error } = await new Resend(key).emails.send(
    {
      from: decision.from,
      to,
      subject: body.subject,
      html: body.html,
      text: body.text,
      replyTo: REPLY_TO,
      headers: unsubscribeUrl
        ? { "List-Unsubscribe": `<${unsubscribeUrl}>, <mailto:${REPLY_TO}?subject=unsubscribe>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
        : undefined,
    },
    { idempotencyKey: `digixmas-${mailKey(code, mail)}` },
  );

  await logEmail(code, mail, { ok: !error, mode: decision.mode, to: decision.to, toActual: to, providerId: data?.id ?? null, error: error?.message });
  return error
    ? { sent: false, mode: decision.mode, to, error: error.message }
    : { sent: true, mode: decision.mode, to };
}

export { preflight };
