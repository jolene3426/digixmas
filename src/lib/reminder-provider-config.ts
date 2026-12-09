import 'server-only';
import { createReminderRenderer } from './reminder-copy';
import { createResendProvider } from './resend-provider';

/**
 * Production delivery requires a deliberate production configuration.
 * Preview delivery is a separate test mode: it only exists with an explicit
 * recipient allowlist, and every message is checked against that list before
 * Resend can be called.
 */
export function configuredReminderProvider(
  env: NodeJS.ProcessEnv,
  dependencies: { request?: typeof fetch } = {},
) {
  if (env.REMINDER_EMAIL_ENABLED !== 'true') return null;

  const {
    RESEND_API_KEY: key,
    RESEND_FROM: from,
    RESEND_REPLY_TO: replyTo,
    REMINDER_COPY_JSON: copy,
    APP_ORIGIN: appOrigin,
    AUTH_SECRET: secret,
  } = env;

  if (env.VERCEL_ENV === 'production') {
    if (!key || !from || !replyTo || !copy || !appOrigin || !secret) return null;
    return createResendProvider({
      apiKey: key,
      from,
      replyTo,
      render: createReminderRenderer(copy, appOrigin, secret, { from, replyTo }),
      request: dependencies.request,
    });
  }

  if (env.VERCEL_ENV !== 'preview') return null;

  const allowlist = new Set(
    (env.REMINDER_TEST_RECIPIENTS ?? '')
      .split(',')
      .map(address => address.trim().toLowerCase())
      .filter(Boolean),
  );
  if (!allowlist.size) return null;

  const previewKey = key?.trim();
  const previewFrom = from?.trim();
  const previewReplyTo = replyTo?.trim();
  const previewCopy = copy?.trim();
  const previewSecret = secret?.trim();
  const vercelHost = env.VERCEL_URL?.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
  // Preview links must stay on the deployment where the recipient claimed the
  // gift, so the login session matches; APP_ORIGIN may point at another alias.
  const origin = (vercelHost ? `https://${vercelHost}` : '') || appOrigin?.trim() || '';
  if (!previewKey || !previewFrom || !previewReplyTo || !previewCopy || !origin || !previewSecret) return null;

  const provider = createResendProvider({
    apiKey: previewKey,
    from: previewFrom,
    replyTo: previewReplyTo,
    render: createReminderRenderer(previewCopy, origin, previewSecret, {
      from: previewFrom,
      replyTo: previewReplyTo,
    }),
    request: dependencies.request,
  });

  return async (reminder: Parameters<typeof provider>[0]): Promise<void> => {
    if (!allowlist.has(reminder.to.trim().toLowerCase())) {
      // A plain Error (not MailNotAcceptedError) makes dispatch mark the
      // outbox row unknown instead of queued for an automatic retry.
      throw new Error('Preview reminder recipient is not allowlisted');
    }
    await provider(reminder);
  };
}
