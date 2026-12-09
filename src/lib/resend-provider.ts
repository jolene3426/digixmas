import 'server-only';
type Reminder = { code: string; kind: string; day: number; to: string; idempotencyKey: string; consentAt: string | null; language?: 'zh' | 'en'; recipient?: string; sender?: string };
type Copy = { subject: string; html: string; text: string; from: string; replyTo: string };
export class MailNotAcceptedError extends Error {}

/** The caller supplies approved copy and credentials; this function never chooses defaults. */
export function createResendProvider(options: { apiKey: string; from: string; replyTo: string; render: (reminder: Reminder) => Copy; request?: typeof fetch }) {
  if (!options.apiKey || !options.from || !options.replyTo) throw new Error('Missing mail configuration');
  const request = options.request ?? fetch;
  return async (reminder: Reminder): Promise<void> => {
    const copy = options.render(reminder);
    if (!copy.subject || !copy.html || !copy.text || !copy.from || !copy.replyTo) throw new Error('Missing approved mail copy');
    const response = await request('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': reminder.idempotencyKey },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ from: copy.from, reply_to: copy.replyTo, to: [reminder.to], subject: copy.subject, html: copy.html, text: copy.text }),
    });
    if (!response.ok) {
      if (response.status >= 400 && response.status < 500) throw new MailNotAcceptedError('Mail provider rejected request');
      throw new Error('Mail provider did not confirm acceptance');
    }
    const result = await response.json().catch(() => null);
    if (!result || typeof result.id !== 'string' || !result.id) throw new Error('Mail provider response is incomplete');
  };
}
