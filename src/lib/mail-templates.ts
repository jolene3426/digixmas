import type { Mail, MailKind } from "./email-rules";
import { REPLY_TO } from "./mail-mode";

/**
 * 已確認稿的五封信。docs/reminder-email-drafts.md 是舊稿，不要拿來覆蓋這裡。
 * 收件人信的取消訂閱連結只帶 token，網址不直接放 email。
 */
type Lang = "zh" | "en";

const subject: Record<MailKind, Record<Lang, string>> = {
  sender_done: { zh: "你的七日禮物做好了", en: "Your seven-day gift is ready" },
  sender_unbound: { zh: "提醒：你的禮物還沒有人領取", en: "Reminder: nobody has claimed your gift yet" },
  day_open: { zh: "今天可以打開一份禮物", en: "A gift is waiting for you today" },
  makeup_open: { zh: "昨天那份還在等你", en: "Yesterday's gift is still waiting" },
  final_day: { zh: "聖誕節快樂，最後一份禮物", en: "Merry Christmas — your last gift" },
};

type Ctx = { giftLink: string; unsubscribeUrl?: string; recipientName?: string };

const body = (mail: Mail, c: Ctx): Record<Lang, string[]> => {
  const who = c.recipientName || "你";
  switch (mail.kind) {
    case "sender_done": return {
      zh: ["七日禮物做好了，連結傳給對方就能開始。對方第一次用 Google 登入時會完成綁定。"],
      en: ["Your seven-day gift is ready. Send the link to them — they'll be bound on their first Google sign-in."],
    };
    case "sender_unbound": return {
      zh: ["你的禮物還沒有人領取。把連結再傳給對方一次吧，12/19 就開始了。"],
      en: ["Nobody has claimed your gift yet. Send the link again — it starts on Dec 19."],
    };
    case "day_open": return {
      zh: [`第 ${mail.day} 天到了，${who}今天可以打開一份禮物。`],
      en: [`Day ${mail.day} is here. You can open a gift today.`],
    };
    case "makeup_open": return {
      zh: [`第 ${mail.day} 天那份還沒打開，今天再開也還在。`],
      en: [`Day ${mail.day} is still unopened — it'll be there when you open it today.`],
    };
    case "final_day": return {
      zh: ["聖誕節快樂！今天是第七天，最後一份禮物已經在樹上了。"],
      en: ["Merry Christmas! Today is day seven — the last gift is on the tree."],
    };
  }
};

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

export function renderMail(mail: Mail, lang: Lang, c: Ctx): { subject: string; html: string; text: string } {
  const lines = body(mail, c)[lang];
  const cta = lang === "zh" ? "打開禮物" : "Open the gift";
  const foot = lang === "zh" ? `有問題請寫信到 ${REPLY_TO}` : `Questions? Write to ${REPLY_TO}`;
  const unsub = c.unsubscribeUrl
    ? lang === "zh" ? `<a href="${c.unsubscribeUrl}">不要再收到提醒信</a>` : `<a href="${c.unsubscribeUrl}">Stop receiving reminder emails</a>`
    : "";
  const html = [
    ...lines.map(l => `<p>${esc(l)}</p>`),
    `<p><a href="${c.giftLink}">${cta}</a></p>`,
    `<p style="color:#666;font-size:12px">${esc(foot)}</p>`,
    unsub ? `<p style="color:#666;font-size:12px">${unsub}</p>` : "",
  ].filter(Boolean).join("\n");
  const text = [...lines, "", `${cta}: ${c.giftLink}`, "", foot, unsub ? `${lang === "zh" ? "取消訂閱" : "Unsubscribe"}: ${c.unsubscribeUrl}` : ""].join("\n").trim();
  return { subject: subject[mail.kind][lang], html, text };
}
