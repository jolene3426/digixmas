import { sql } from "./db";
import { isGiftCode } from "./gift-code";

export type Settings = {
  timezone: string | null;
  email_consent: boolean;
  consent_at: string | null;
  revoked_at: string | null;
  name: string | null;
};

export async function getSettings(code: string): Promise<Settings | null> {
  if (!isGiftCode(code)) return null;
  const rows = await sql()`select timezone, email_consent, consent_at, revoked_at, name from digixmas.recipient_settings where gift_code = ${code}`;
  return (rows[0] as Settings) ?? null;
}

/** 收件人取消提醒信。只把 email_consent 關掉並記時間，不動綁定。 */
export async function unsubscribe(code: string): Promise<boolean> {
  if (!isGiftCode(code)) return false;
  const rows = await sql()`
    update digixmas.recipient_settings
       set email_consent = false, revoked_at = now(), updated_at = now()
     where gift_code = ${code} and email_consent
    returning gift_code`;
  return rows.length > 0;
}

/** 收件人第一次填名字＋同意收信；時區由瀏覽器帶入。同意與取消都記時間。 */
export async function saveSettings(code: string, input: { name?: string; timezone?: string; emailConsent?: boolean }): Promise<Settings | null> {
  if (!isGiftCode(code)) return null;
  const consent = input.emailConsent;
  const rows = await sql()`
    insert into digixmas.recipient_settings (gift_code, name, timezone, email_consent, consent_at, revoked_at)
    values (${code}, ${input.name ?? null}, ${input.timezone ?? null}, ${consent ?? false},
            ${consent === true ? new Date().toISOString() : null},
            ${consent === false ? new Date().toISOString() : null})
    on conflict (gift_code) do update set
      name = coalesce(excluded.name, digixmas.recipient_settings.name),
      timezone = coalesce(excluded.timezone, digixmas.recipient_settings.timezone),
      email_consent = case when ${consent === undefined} then digixmas.recipient_settings.email_consent else excluded.email_consent end,
      consent_at = case when ${consent === true} then excluded.consent_at else digixmas.recipient_settings.consent_at end,
      revoked_at = case when ${consent === false} then now() else null end,
      updated_at = now()
    returning timezone, email_consent, consent_at, revoked_at, name`;
  return (rows[0] as Settings) ?? null;
}
