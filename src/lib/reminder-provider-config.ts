import 'server-only';
import { createReminderRenderer } from './reminder-copy';
import { createResendProvider } from './resend-provider';

/** Actual delivery requires a deliberate production-only configuration. */
export function configuredReminderProvider(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_ENV !== 'production' || env.REMINDER_EMAIL_ENABLED !== 'true') return null;
  const { RESEND_API_KEY: key, RESEND_FROM: from, RESEND_REPLY_TO: replyTo, REMINDER_COPY_JSON: copy, APP_ORIGIN: origin, AUTH_SECRET: secret } = env;
  if (!key || !from || !replyTo || !copy || !origin || !secret) return null;
  return createResendProvider({ apiKey: key, from, replyTo, render: createReminderRenderer(copy, origin, secret, { from, replyTo }) });
}
