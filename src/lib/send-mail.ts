/**
 * 寄一封信：先過 mail-mode.decide()，再依模式決定真的呼叫 Resend 或只寫紀錄。
 * 回傳值裡不帶任何金鑰。
 */
import { Resend } from "resend";
import { logEmail, idempotencyKey, type Mail } from "./email-rules";
import { decide, preflight, REPLY_TO, sandboxAddress } from "./mail-mode";
import { renderMail } from "./mail-templates";
import { getGift } from "./gift-store";
import { getSettings } from "./recipient-settings";
import { unsubscribeUrl } from "./unsubscribe-token";

export type SendResult = {
  sent: boolean;
  mode: string;
  to: string[];
  error?: string;
  blocked?: string;
  /** true = 呼叫了但結果不明，email_log 仍是 pending，下一輪要用同一把 idempotencyKey 重送。 */
  pending?: boolean;
};

const appUrl = () => (process.env.APP_URL ?? "https://digi-xmas.com").replace(/\/+$/, "");

/** 同一封信（gift_code + kind + day）只送一次；key 由 email-rules 產生，重試沿用同一把。 */
const mailKey = (code: string, mail: Mail) => idempotencyKey(code, mail);

/**
 * 呼叫 Resend。把「明確失敗」與「結果不明」分開：
 * 明確失敗（Resend 回了 error）→ failed，不再重試；
 * 逾時、網路斷、process 被砍 → 丟 UnclearSend 讓上層維持 pending，下一輪用同一把 key 重送。
 */
class UnclearSend extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnclearSend";
  }
}

/** 明確代表「這封信沒寄成，重送也不會成」的錯誤。其他都當結果不明。 */
const isDefinitiveFailure = (err: unknown): boolean => {
  const name = (err as { name?: string })?.name ?? "";
  const status = (err as { statusCode?: number })?.statusCode ?? 0;
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return true;
  return /validation_error|invalid_|not_found|missing_/i.test(name);
};

export async function sendMail(code: string, mail: Mail, opts: { retry?: boolean } = {}): Promise<SendResult> {
  const decision = decide(mail.to);
  if ("blocked" in decision) {
    await logEmail(code, mail, { status: "failed", mode: decision.mode, to: decision.to, error: decision.blocked });
    return { sent: false, mode: decision.mode, to: decision.to, blocked: decision.blocked };
  }

  // sandbox 一律把收件人改寫成 Resend 測試信箱，避免誤寄真人。
  const to = decision.mode === "sandbox" ? decision.to.map(() => sandboxAddress(mailKey(code, mail))) : decision.to;
  // 路徑由 unsubscribe-token.ts 的 UNSUBSCRIBE_PATH 決定，與實際 route handler 綁在一起，
  // 不會再出現「信裡寫 /unsubscribe、handler 在 /api/unsubscribe」造成 404。
  const unsubLink = mail.audience === "recipient" ? unsubscribeUrl(appUrl(), code) : undefined;

  if (decision.mode === "log") {
    await logEmail(code, mail, { status: "sent", mode: "log", to: decision.to, toActual: to.length ? to : decision.to, providerId: null });
    return { sent: false, mode: "log", to: decision.to };
  }

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    await logEmail(code, mail, { status: "failed", mode: decision.mode, to: decision.to, toActual: to, error: "RESEND_API_KEY 名稱不存在" });
    return { sent: false, mode: decision.mode, to, error: "RESEND_API_KEY 名稱不存在" };
  }

  const [gift, settings] = await Promise.all([getGift(code), getSettings(code)]);
  const lang = (settings?.timezone ?? "").match(/^Asia\/(Taipei|Tokyo|Shanghai|Hong_Kong)/) || !settings?.timezone ? "zh" : "en";
  const body = renderMail(mail, lang, {
    giftLink: `${appUrl()}/gift/${code}?from=email`,
    unsubscribeUrl: unsubLink,
    recipientName: gift?.recipient_name ?? undefined,
  });

  // 1. 先落地 pending。從這一行之後，不管程式怎麼死，都還有一列可查、可重試。
  await logEmail(code, mail, { status: "pending", mode: decision.mode, to: decision.to, toActual: to });

  // 2. 才呼叫 Resend。key 對同一封信固定，重試也是同一把。
  try {
    const { data, error } = await new Resend(key).emails.send(
      {
        from: decision.from,
        to,
        subject: body.subject,
        html: body.html,
        text: body.text,
        replyTo: REPLY_TO,
        headers: unsubLink
          ? { "List-Unsubscribe": `<${unsubLink}>, <mailto:${REPLY_TO}?subject=unsubscribe>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
          : undefined,
      },
      { idempotencyKey: mailKey(code, mail) },
    );

    if (error) {
      await logEmail(code, mail, { status: "failed", mode: decision.mode, to: decision.to, toActual: to, error: error.message });
      return { sent: false, mode: decision.mode, to, error: error.message };
    }

    // 3. 有 id 才算真的送出。
    await logEmail(code, mail, {
      status: "sent", mode: decision.mode, to: decision.to, toActual: to, providerId: data?.id ?? null,
    });
    return { sent: true, mode: decision.mode, to };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isDefinitiveFailure(err)) {
      await logEmail(code, mail, { status: "failed", mode: decision.mode, to: decision.to, toActual: to, error: message });
      return { sent: false, mode: decision.mode, to, error: message };
    }
    // 逾時／斷線／未知：保持 pending，把錯誤記在旁邊供排查，下一輪用同一把 key 重送。
    await logEmail(code, mail, { status: "pending", mode: decision.mode, to: decision.to, toActual: to, error: `結果不明：${message}`, retry: opts.retry });
    return { sent: false, mode: decision.mode, to, error: `結果不明：${message}`, pending: true };
  }
}

export { preflight, UnclearSend };
