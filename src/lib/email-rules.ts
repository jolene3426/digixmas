import { sql } from "./db";
import { getGift } from "./gift-store";
import { getSettings } from "./recipient-settings";
import { getProgress } from "./progress";

/**
 * 寄信規則只依 email_log 與 opens 現況判斷，可重複執行不會重複寄。
 * 全部以「日期」判斷，不處理跨時區的 18:30 精確時刻——排程器每天跑一次，
 * 由排程時間決定實際寄出時刻。
 */
export type MailKind = "sender_done" | "sender_unbound" | "day_open" | "makeup_open" | "final_day";
export type Mail = { kind: MailKind; audience: "sender" | "recipient"; day?: number; to: string };

const DAY_START = Date.UTC(2026, 11, 19);
const dayIndex = (now: Date) => Math.floor((now.getTime() - DAY_START) / 86_400_000) + 1; // 12/19 = 1

export async function dueEmails(code: string, now = new Date()): Promise<Mail[]> {
  if (!giftCodeOk(code)) return [];
  const gift = await getGift(code);
  if (!gift) return [];
  const sent = await sql()`select kind, day from digixmas.email_log where gift_code = ${code} and ok`;
  const sentKeys = new Set(sent.map(r => `${r.kind}:${r.day ?? ""}`));
  const has = (k: MailKind, day?: number) => sentKeys.has(`${k}:${day ?? ""}`);
  const out: Mail[] = [];
  const today = dayIndex(now);

  // 寄件人：未綁定提醒（12/21 之後仍未綁定，只寄一次）。
  if (!gift.recipient_email && today >= 3 && !has("sender_unbound")) {
    out.push({ kind: "sender_unbound", audience: "sender", to: gift.sender_email });
  }

  const settings = await getSettings(code);
  if (!settings?.email_consent || !gift.recipient_email) return out;
  const to = gift.recipient_email;
  const { opens } = await getProgress(code);

  if (today >= 1 && today <= 7 && !has("day_open", today)) {
    out.push({ kind: "day_open", audience: "recipient", day: today, to });
  }
  // 昨天沒打開 → 今天補開提醒；整段最多兩封。
  const yesterday = opens.find(o => o.day === today - 1);
  const makeupSent = sent.filter(r => r.kind === "makeup_open").length;
  if (today >= 2 && yesterday && !yesterday.opened_date && makeupSent < 2 && !has("makeup_open", today - 1) && !has("makeup_open", today)) {
    out.push({ kind: "makeup_open", audience: "recipient", day: today - 1, to });
  }
  if (today === 7 && !has("final_day", 7)) {
    if (!opens.find(o => o.day === 7)?.opened_date) out.push({ kind: "final_day", audience: "recipient", day: 7, to });
  }
  return out;
}

export async function logEmail(code: string, mail: Mail, ok: boolean, providerId?: string): Promise<void> {
  await sql()`insert into digixmas.email_log (gift_code, kind, audience, day, ok) values (${code}, ${mail.kind}, ${mail.audience}, ${mail.day ?? null}, ${ok})`;
  void providerId;
}

const giftCodeOk = (c: string) => /^[a-hj-km-np-z2-9]{12}$/.test(c);
