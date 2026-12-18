import 'server-only';
import { sql } from "@/lib/db";
import { isGiftCode } from "./gift-code";
import { packingMode } from './countdown';
import type { Gift } from './gift-store';
import { isValidTimeZone } from './progress';

// Changing consent, language or profile must not move a packed calendar's midnight.
export function settingsTimeZone(gift: Pick<Gift, 'allow_early_start' | 'sender_timezone' | 'completed_at'>, requested: string | undefined) {
  const zone = gift.sender_timezone;
  if (gift.allow_early_start && zone && isValidTimeZone(zone) && gift.completed_at &&
      packingMode(new Date(gift.completed_at), zone) === 'packed') return zone;
  return requested;
}

export function earlyConfirmationLanguage(consent: unknown, language: unknown, timezone: unknown, now: Date): 'zh' | 'en' | undefined {
  if (consent !== true || (language !== 'zh' && language !== 'en') || typeof timezone !== 'string' || !isValidTimeZone(timezone) || !Number.isFinite(now.getTime())) return undefined;
  const date = new Intl.DateTimeFormat('en-CA', {timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  return date < '2026-12-19' ? language : undefined;
}

export type Settings = {
  start_date?: string | null;
  timezone: string | null;
  email_consent: boolean;
  consent_at: string | null;
  revoked_at: string | null;
  name: string | null;
  language: 'zh' | 'en' | null;
};

export async function getSettings(code: string): Promise<Settings | null> {
  if (!isGiftCode(code)) return null;
  const rows = await sql()`select timezone, email_consent, consent_at, revoked_at, name, language, to_jsonb(s)->>'start_date' as start_date from digixmas.recipient_settings s where gift_code = ${code}`;
  return (rows[0] as Settings) ?? null;
}

/**
 * 收件人填名字／同意收信；時區由瀏覽器帶入。
 * language 是使用者在畫面上實際選的介面語言，存起來給之後所有排程提醒信用，
 * 不用姓名、信箱或時區去猜。
 */
export async function saveSettings(code: string, input: { name?: string; timezone?: string; emailConsent?: boolean; confirmationLanguage?: 'zh' | 'en'; language?: 'zh' | 'en' }): Promise<Settings | null> {
  return saveSettingsWithQuery(sql().query, code, input);
}

export async function saveSettingsWithQuery(query: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>, code: string, input: { name?: string; timezone?: string; emailConsent?: boolean; confirmationLanguage?: 'zh' | 'en'; language?: 'zh' | 'en' }): Promise<Settings | null> {
  if (!isGiftCode(code)) return null;
  const consent = input.emailConsent;
  const selected = input.language === 'zh' || input.language === 'en' ? input.language : null;
  const rows = await query(`
    WITH saved AS (insert into digixmas.recipient_settings (gift_code, name, timezone, email_consent, consent_at, revoked_at, language)
    values ($1, $2, $3, $4,
            case when $5::boolean then now() else null end,
            case when $6::boolean then now() else null end,
            $9)
    on conflict (gift_code) do update set
      name = coalesce(excluded.name, digixmas.recipient_settings.name),
      timezone = coalesce(excluded.timezone, digixmas.recipient_settings.timezone),
      language = coalesce(excluded.language, digixmas.recipient_settings.language),
      email_consent = case when $7::boolean then digixmas.recipient_settings.email_consent else excluded.email_consent end,
      consent_at = case when $5::boolean and (not digixmas.recipient_settings.email_consent or digixmas.recipient_settings.consent_at is null) then excluded.consent_at else digixmas.recipient_settings.consent_at end,
      revoked_at = case when $6::boolean then excluded.revoked_at else digixmas.recipient_settings.revoked_at end,
      updated_at = now()
    returning gift_code, timezone, email_consent, consent_at, revoked_at, name, language), queued AS (
      INSERT INTO digixmas.reminder_outbox (gift_code,kind,day,status,language)
      SELECT gift_code,'recipient_confirm',0,'queued',$8 FROM saved
      WHERE $8::text IS NOT NULL AND email_consent=true
      ON CONFLICT (gift_code,kind,day) DO UPDATE SET status='queued',updated_at=now()
      WHERE digixmas.reminder_outbox.status='cancelled'
    ) SELECT timezone, email_consent, consent_at, revoked_at, name, language FROM saved`, [code, input.name ?? null, input.timezone ?? null, consent ?? false, consent === true, consent === false, consent === undefined, consent === true ? input.confirmationLanguage ?? null : null, selected]);
  return (rows[0] as Settings) ?? null;
}
