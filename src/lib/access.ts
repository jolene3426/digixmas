import 'server-only';
import { sql } from "./db";
import { isGiftCode } from "./gift-code";
import type { Gift } from "./gift-store";

export type LoginResult =
  | { action: "preview"; gift: Gift }        // 寄件人：只看不寫
  | { action: "bound"; gift: Gift }          // 這次綁定成功
  | { action: "enter"; gift: Gift }          // 已是收件人
  | { action: "blocked"; gift: Gift }        // 已有別人是收件人
  | { action: "missing" };

type BindingStore = {
  get(code: string): Promise<Gift | null>;
  bind(code: string, email: string, country: string | null, flexible?: boolean): Promise<Gift | null>;
};

/**
 * 收件人綁定：第一個非寄件人登入者寫入 recipient_email，且永久不變。
 * 用單一 SQL 的 where 條件保證併發下也只有一個人綁得上去。
 */
export async function resolveLogin(code: string, email: string, country: string | null = null, schedule?: { timezone: string; now: Date }): Promise<LoginResult> {
  return resolveLoginWithStore(code, email, country, createBindingStore(sql().query, schedule));
}

export function createBindingStore(query: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>, schedule?: { timezone: string; now: Date }): BindingStore {
  return {
    get: async giftCode => ((await query("select * from digixmas.gifts where gift_code = $1", [giftCode]))[0] as Gift) ?? null,
    bind: async (giftCode, recipientEmail, recipientCountry, flexible) => {
      if (flexible && schedule) {
        const rows = await query(`
          WITH claimed AS (
            UPDATE digixmas.gifts
               SET recipient_email=$2, bound_date=($4::timestamptz AT TIME ZONE $5)::date, recipient_country=$3
             WHERE gift_code=$1 AND completed_at IS NOT NULL AND recipient_email IS NULL AND sender_email<>$2
            RETURNING *
          ), scheduled AS (
            INSERT INTO digixmas.recipient_settings (gift_code, timezone, start_date)
            SELECT gift_code, $5, ($4::timestamptz AT TIME ZONE $5)::date FROM claimed
            ON CONFLICT (gift_code) DO UPDATE SET
              timezone=COALESCE(digixmas.recipient_settings.timezone, EXCLUDED.timezone),
              -- An unbound packed calendar has a start date but no recipient zone yet.
              -- Translate the packing instant once. Later visits never execute this claim.
              start_date=CASE
                WHEN digixmas.recipient_settings.start_date > DATE '2026-12-19'
                  AND digixmas.recipient_settings.timezone IS NULL
                THEN (SELECT (completed_at AT TIME ZONE $5)::date FROM claimed)
                ELSE COALESCE(digixmas.recipient_settings.start_date,
                  ($4::timestamptz AT TIME ZONE COALESCE(digixmas.recipient_settings.timezone, EXCLUDED.timezone))::date)
              END
          ) SELECT * FROM claimed`, [giftCode, recipientEmail, recipientCountry, schedule.now.toISOString(), schedule.timezone]);
        return (rows[0] as Gift) ?? null;
      }
      const rows = await query(`
        update digixmas.gifts
           set recipient_email = $2, bound_date = current_date, recipient_country = $3
         where gift_code = $1 and completed_at is not null and recipient_email is null and sender_email <> $2
        returning *`, [giftCode, recipientEmail, recipientCountry]);
      return (rows[0] as Gift) ?? null;
    },
  };
}

export async function resolveLoginWithStore(code: string, email: string, country: string | null, store: BindingStore): Promise<LoginResult> {
  if (!isGiftCode(code)) return { action: "missing" };
  const gift = await store.get(code);
  if (!gift) return { action: "missing" };
  if (!gift.completed_at) return { action: "missing" };
  if (gift.sender_email === email) return { action: "preview", gift };
  if (gift.recipient_email === email) return { action: "enter", gift };
  if (gift.recipient_email) return { action: "blocked", gift };

  const bound = await store.bind(code, email, country, gift.allow_early_start === true);
  if (bound) return { action: "bound", gift: bound };

  // 同時有人搶先綁定，重讀一次決定是 enter 還是 blocked。
  const after = await store.get(code);
  if (!after) return { action: "missing" };
  return after.recipient_email === email ? { action: "enter", gift: after } : { action: "blocked", gift: after };
}
