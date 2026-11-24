import { sql } from "./db";
import { getGift } from "./gift-store";
import { getSettings } from "./recipient-settings";
import { getProgress } from "./progress";
import { isGiftCode } from "./gift-code";

/**
 * 寄信規則只看 email_log 與 opens 現況，重複跑不會重寄。
 * 已確認的五封：① 製作完成（寄件人）、② 12/21 未綁定（寄件人）、
 * ④ 12/19 第一天開格（收件人）、⑤ 補開最多兩封（收件人）、⑥ 12/25 最後一天（收件人）。
 * 卡關點在 12/19、12/21、12/25 三天；12/19 至 12/25 期間的其餘日子沒有收件人信。
 * 全部以日期判斷，不處理各時區 18:30；排程每天跑一次，寄出時刻由排程決定。
 */
export type MailKind = "sender_done" | "sender_unbound" | "day_open" | "makeup_open" | "final_day";
export type Mail = { kind: MailKind; audience: "sender" | "recipient"; day?: number; to: string };

const DAY_START = Date.UTC(2026, 11, 19);
const dayIndex = (now: Date) => Math.floor((now.getTime() - DAY_START) / 86_400_000) + 1; // 12/19 = 1

/** 補開信涵蓋哪一天：12/20 只有前一天可補，12/22–12/24 補前一天（第三天已沒有未開的格子）。 */
const makeupTarget = (today: number) => (today === 2 ? 1 : today >= 4 && today <= 6 ? today - 1 : null);

export async function dueEmails(code: string, now = new Date()): Promise<Mail[]> {
  if (!isGiftCode(code)) return [];
  const gift = await getGift(code);
  if (!gift) return [];
  const sent = await sql()`select kind, day from digixmas.email_log where gift_code = ${code} and ok`;
  const sentKeys = new Set(sent.map(r => `${r.kind}:${r.day ?? ""}`));
  const has = (k: MailKind, day?: number) => sentKeys.has(`${k}:${day ?? ""}`);
  const out: Mail[] = [];
  const today = dayIndex(now);

  // ① 製作完成 → 立刻寄給寄件人（cron 不會漏，completeGift 當下也會寄一次）。
  if (gift.completed_at && !has("sender_done")) {
    out.push({ kind: "sender_done", audience: "sender", to: gift.sender_email });
  }
  // ② 12/21 之後仍未綁定，只寄一次。
  if (!gift.recipient_email && today >= 3 && !has("sender_unbound")) {
    out.push({ kind: "sender_unbound", audience: "sender", to: gift.sender_email });
  }

  const settings = await getSettings(code);
  if (!settings?.email_consent || settings.revoked_at || !gift.recipient_email) return out;
  const to = gift.recipient_email;
  const { opens } = await getProgress(code);
  const opened = (day: number) => Boolean(opens.find(o => o.day === day)?.opened_date);

  // ④ 12/19 第一天開格。
  if (today === 1 && !has("day_open", 1)) {
    out.push({ kind: "day_open", audience: "recipient", day: 1, to });
  }
  // ⑤ 前一天沒打開 → 今天補開，整段最多兩封。
  const target = makeupTarget(today);
  const makeupSent = sent.filter(r => r.kind === "makeup_open").length;
  if (target && !opened(target) && makeupSent < 2 && !has("makeup_open", target)) {
    out.push({ kind: "makeup_open", audience: "recipient", day: target, to });
  }
  // ⑥ 12/25 最後一天。
  if (today === 7 && !opened(7) && !has("final_day", 7)) {
    out.push({ kind: "final_day", audience: "recipient", day: 7, to });
  }
  return out;
}

export type LogDetail = {
  ok: boolean;
  mode?: string;
  to?: string[];
  /** 實際送出的地址；sandbox 會被改寫成 resend.dev。 */
  toActual?: string[] | null;
  providerId?: string | null;
  error?: string;
};

/**
 * 每寄一次寫一列。成功的同 (gift_code, kind, day) 由 migration 004 的唯一約束擋重複，
 * 所以併發撞到時這裡吞掉 conflict，不讓排程整個掛掉。
 */
export async function logEmail(code: string, mail: Mail, detail: LogDetail | boolean, providerId?: string): Promise<void> {
  const d: LogDetail = typeof detail === "boolean" ? { ok: detail, providerId } : detail;
  await sql()`
    insert into digixmas.email_log
      (gift_code, kind, audience, day, ok, mode, to_email, to_actual, provider_id, error)
    values (${code}, ${mail.kind}, ${mail.audience}, ${mail.day ?? null}, ${d.ok},
            ${d.mode ?? null}, ${d.to?.[0] ?? null}, ${d.toActual?.join(", ") ?? null},
            ${d.providerId ?? null}, ${d.error ?? null})
    on conflict (gift_code, kind, coalesce(day, 0)) where ok do nothing`;
}
