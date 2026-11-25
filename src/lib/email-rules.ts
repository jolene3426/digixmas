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
  const sent = await sql()`select kind, day from digixmas.email_log where gift_code = ${code} and status in ('sent', 'pending')`;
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

export type MailStatus = "pending" | "sent" | "failed";

export type LogDetail = {
  status: MailStatus;
  mode?: string;
  to?: string[];
  /** 實際送出的地址；sandbox 會被改寫成 resend.dev。 */
  toActual?: string[] | null;
  providerId?: string | null;
  error?: string;
  /** 這次是不是一次重試（沿用既有 key），用來累計 attempts。 */
  retry?: boolean;
};

/**
 * 同一封信固定不變的 idempotencyKey。
 * 重試時必須沿用同一把——resend 端靠它認出「這是同一封」，
 * 換一把就等於寄一封新信，防重就失效了。
 * 用它當主鍵的一部分，同一封信在 email_log 只會有一列。
 */
export const idempotencyKey = (code: string, mail: Mail) =>
  `digixmas-${code}-${mail.kind}-${mail.day ?? 0}`;

/**
 * 一封信一列，反覆更新狀態（migration 005 的唯一索引保證不會長出第二列）。
 * 先寫 pending 再寄，是為了讓「呼叫送出後就沒下文」的情況留下痕跡：
 * 程式中途死掉、逾時、proc 被砍，都還有一列 pending 可以靠下一輪接手。
 */
export async function logEmail(code: string, mail: Mail, detail: LogDetail): Promise<void> {
  const d = detail;
  await sql()`
    insert into digixmas.email_log
      (gift_code, kind, audience, day, ok, status, mode, to_email, to_actual,
       provider_id, error, idempotency_key, attempts, last_attempt_at, updated_at)
    values (${code}, ${mail.kind}, ${mail.audience}, ${mail.day ?? null}, ${d.status === "sent"},
            ${d.status}, ${d.mode ?? null}, ${d.to?.[0] ?? null}, ${d.toActual?.join(", ") ?? null},
            ${d.providerId ?? null}, ${d.error ?? null}, ${idempotencyKey(code, mail)},
            1, now(), now())
    on conflict (gift_code, kind, coalesce(day, 0)) do update set
      status          = excluded.status,
      ok              = excluded.ok,
      mode            = coalesce(excluded.mode, digixmas.email_log.mode),
      to_email        = coalesce(excluded.to_email, digixmas.email_log.to_email),
      to_actual       = coalesce(excluded.to_actual, digixmas.email_log.to_actual),
      provider_id     = coalesce(excluded.provider_id, digixmas.email_log.provider_id),
      error           = excluded.error,
      attempts        = digixmas.email_log.attempts + 1,
      last_attempt_at = now(),
      updated_at      = now()`;
}

/** 重試上限：Resend 的 idempotencyKey 只保留 24 小時，超過就重送也會被當新信。 */
export const MAX_ATTEMPTS = 3;
export const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type PendingRow = {
  id: number;
  gift_code: string;
  kind: MailKind;
  audience: "sender" | "recipient";
  day: number | null;
  to_email: string | null;
  idempotency_key: string;
  attempts: number;
  last_attempt_at: string | null;
  age_ms: number;
};

/** 還要重試的 pending：24 小時內、次數未滿。 */
export function retryable(row: Pick<PendingRow, "attempts" | "age_ms">): boolean {
  return row.attempts < MAX_ATTEMPTS && row.age_ms < RETRY_WINDOW_MS;
}

/**
 * 掃出上一輪留下的 pending。呼叫端要用 row.idempotency_key 原樣重送。
 * 同時把「超過 24 小時或次數用盡」的 pending 收成 failed，之後不再寄。
 */
export async function takePendingRetries(now = new Date()): Promise<PendingRow[]> {
  const rows = (await sql()`
    select id, gift_code, kind, audience, day, to_email, idempotency_key, attempts,
           last_attempt_at,
           extract(epoch from (${now.toISOString()}::timestamptz - coalesce(last_attempt_at, sent_at))) * 1000 as age_ms
    from digixmas.email_log
    where status = 'pending'
    order by last_attempt_at nulls first, id`) as PendingRow[];

  const live: PendingRow[] = [];
  const exhausted: number[] = [];
  for (const row of rows) {
    const age = Number(row.age_ms);
    if (row.attempts < MAX_ATTEMPTS && age < RETRY_WINDOW_MS) {
      live.push({ ...row, age_ms: age, attempts: Number(row.attempts) });
    } else {
      exhausted.push(Number(row.id));
    }
  }
  if (exhausted.length) {
    await sql()`
      update digixmas.email_log
      set status = 'failed', ok = false, updated_at = now(),
          error = coalesce(error || ' / ', '') || '重試用盡（超過 24 小時或 3 次），不再寄'
      where id = any(${exhausted}) and status = 'pending'`;
  }
  return live;
}
