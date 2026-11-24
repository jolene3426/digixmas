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

/** 收件人第一次填名字＋同意收信；時區由瀏覽器帶入。同意與取消都記時間。 */
export async function saveSettings(code: string, input: { name?: string; timezone?: string; emailConsent?: boolean }): Promise<Settings | null> {
  return saveSettingsWithQuery(sql().query, code, input);
}

export async function saveSettingsWithQuery(query: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>, code: string, input: { name?: string; timezone?: string; emailConsent?: boolean }): Promise<Settings | null> {
  if (!isGiftCode(code)) return null;
  const consent = input.emailConsent;
  const rows = await query(`
    insert into digixmas.recipient_settings (gift_code, name, timezone, email_consent, consent_at, revoked_at)
    values ($1, $2, $3, $4,
            case when $5::boolean then now() else null end,
            case when $6::boolean then now() else null end)
    on conflict (gift_code) do update set
      name = coalesce(excluded.name, digixmas.recipient_settings.name),
      timezone = coalesce(excluded.timezone, digixmas.recipient_settings.timezone),
      email_consent = case when $7::boolean then digixmas.recipient_settings.email_consent else excluded.email_consent end,
      consent_at = case when $5::boolean and (not digixmas.recipient_settings.email_consent or digixmas.recipient_settings.consent_at is null) then excluded.consent_at else digixmas.recipient_settings.consent_at end,
      revoked_at = case when $6::boolean then excluded.revoked_at else digixmas.recipient_settings.revoked_at end,
      updated_at = now()
    returning timezone, email_consent, consent_at, revoked_at, name`, [code, input.name ?? null, input.timezone ?? null, consent ?? false, consent === true, consent === false, consent === undefined]);
  return (rows[0] as Settings) ?? null;
}
