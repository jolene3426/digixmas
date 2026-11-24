/**
 * 寄信隔離。所有對外寄信都先過 decide()：它回傳最終 from / to 與是否真的會送出。
 * 規則：
 * - EMAIL_MODE 只認 log | sandbox | live。未設定時，只有 VERCEL_ENV=production 才可能是 live，其餘一律 log。
 * - live 需要 VERCEL_ENV=production 且 EMAIL_MODE=live 同時成立；其他環境就算設 live 也降級成 log。
 * - log 不對外送，只寫紀錄。
 * - sandbox 只能寄到 Resend 測試信箱，from 固定 onboarding@resend.dev。
 * - EMAIL_ALLOWLIST 有值時，live 只能寄到清單裡的地址。
 */

export type MailMode = "log" | "sandbox" | "live";
export type Env = Record<string, string | undefined>;

export const SANDBOX_FROM = "DigiXmas <onboarding@resend.dev>";
export const DEFAULT_FROM = "DigiXmas <hello@digi-xmas.com>";
export const REPLY_TO = "privacy@digi-xmas.com";

export type Decision =
  | { mode: "log"; external: false; from: string; to: string[]; reason: string }
  | { mode: "sandbox"; external: true; from: string; to: string[] }
  | { mode: "live"; external: true; from: string; to: string[] }
  | { mode: "log"; external: false; from: string; to: string[]; blocked: string };

/** 官方測試信箱：bounced@ / complained@ / suppressed@。 */
const SANDBOX_ADDRESS = /^(delivered\+[^@\s]+|bounced|complained|suppressed)@resend\.dev$/;

export function resolveMode(env: Env = process.env): MailMode {
  const raw = env.EMAIL_MODE?.trim().toLowerCase();
  if (raw === "sandbox") return "sandbox";
  if (raw === "live") return env.VERCEL_ENV === "production" ? "live" : "log";
  return "log"; // 未設定或亂填一律 log
}

const emailOf = (value: string) => {
  const m = /<([^>]+)>/.exec(value);
  return (m ? m[1] : value).trim().toLowerCase();
};

export function decide(to: string | string[], env: Env = process.env): Decision {
  const recipients = (Array.isArray(to) ? to : [to]).map(emailOf);
  const mode = resolveMode(env);
  const liveFrom = env.RESEND_FROM?.trim() || DEFAULT_FROM;

  if (mode === "log") {
    return { mode, external: false, from: liveFrom, to: recipients, reason: reasonFor(env) };
  }
  if (mode === "sandbox") {
    const bad = recipients.filter(r => !SANDBOX_ADDRESS.test(r));
    if (bad.length) return { mode: "log", external: false, from: SANDBOX_FROM, to: recipients, blocked: `sandbox 只寄到 resend.dev 測試信箱，拒絕：${bad.join(", ")}` };
    return { mode, external: true, from: SANDBOX_FROM, to: recipients };
  }
  const allow = env.EMAIL_ALLOWLIST?.split(",").map(s => emailOf(s)).filter(Boolean);
  if (allow?.length) {
    const bad = recipients.filter(r => !allow.includes(r));
    if (bad.length) return { mode: "log", external: false, from: liveFrom, to: recipients, blocked: `不在 EMAIL_ALLOWLIST，拒絕：${bad.join(", ")}` };
  }
  return { mode, external: true, from: liveFrom, to: recipients };
}

function reasonFor(env: Env): string {
  const raw = env.EMAIL_MODE?.trim().toLowerCase();
  if (raw === "live") return `EMAIL_MODE=live 但 VERCEL_ENV=${env.VERCEL_ENV ?? "(未設定)"}，降級為 log`;
  if (raw && raw !== "log") return `EMAIL_MODE=${raw} 不認得，視為 log`;
  return "未設定 EMAIL_MODE，預設 log";
}

/** sandbox 把任意收件人改寫成 Resend 測試信箱，回傳改寫後的地址。 */
export const sandboxAddress = (label: string) => `delivered+${label.replace(/[^a-z0-9]/gi, "-").toLowerCase()}@resend.dev`;

/** 預檢：只回答「會不會送出」與名稱存在與否，不讀也不印任何金鑰值。 */
export function preflight(env: Env = process.env): string {
  const d = decide(["preflight@example.com"], env);
  const flag = (name: string) => (env[name] ? "有" : "沒有");
  return [
    `EMAIL_MODE 生效值：${resolveMode(env)}`,
    `VERCEL_ENV：${env.VERCEL_ENV ?? "(未設定)"}`,
    `RESEND_API_KEY 名稱：${flag("RESEND_API_KEY")}`,
    `APP_URL 名稱：${flag("APP_URL")}`,
    `CRON_SECRET 名稱：${flag("CRON_SECRET")}`,
    `EMAIL_ALLOWLIST 名稱：${flag("EMAIL_ALLOWLIST")}`,
    `from：${d.from}`,
    `replyTo：${REPLY_TO}`,
    `實際 to 範例：${d.to.join(", ")}`,
    `會不會對外寄出：${d.external ? "會" : "不會（只寫紀錄）"}`,
    "blocked" in d ? `阻擋原因：${d.blocked}` : "",
  ].filter(Boolean).join("\n");
}

/** 本機看目前設定的預檢輸出。`node --env-file=.env.local --experimental-strip-types --import ./db/ts-resolve.mjs db/mail-preflight.ts` */
if (process.argv[1]?.endsWith("mail-preflight.ts")) console.log(preflight());
