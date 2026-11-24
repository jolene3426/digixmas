import { makeUnsubscribeToken } from './unsubscribe';

type Reminder = { code: string; kind: string; consentAt: string | null };
type Entry = { subject: string; body: string; openLabel: string; unsubscribeLabel: string };
const kinds = ['sender_done', 'sender_unbound', 'start', 'catchup', 'final'];
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Requires explicitly configured copy for all reminder types; no draft is a default. */
export function createReminderRenderer(copyJson: string, origin: string, secret: string) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !secret) throw new Error('Invalid reminder configuration');
  const copy: Record<string, Entry> = JSON.parse(copyJson);
  if (!copy || typeof copy !== 'object' || kinds.some(kind => !copy[kind] || ['subject', 'body', 'openLabel', 'unsubscribeLabel'].some(key => typeof copy[kind][key as keyof Entry] !== 'string' || !copy[kind][key as keyof Entry].trim() || copy[kind][key as keyof Entry].length > 2000))) throw new Error('Reminder copy is incomplete');
  return (reminder: Reminder) => {
    const entry = copy[reminder.kind];
    if (!entry) throw new Error('Unknown reminder kind');
    const openUrl = new URL(reminder.kind === 'sender_done' ? '/workshop' : `/gift/${encodeURIComponent(reminder.code)}?from=email`, base);
    const token = makeUnsubscribeToken(reminder.code, reminder.consentAt, secret);
    const stopUrl = new URL('/api/gift/unsubscribe', base);
    stopUrl.searchParams.set('token', token);
    return { subject: entry.subject, html: `<p>${escapeHtml(entry.body)}</p><p><a href="${escapeHtml(openUrl.toString())}">${escapeHtml(entry.openLabel)}</a></p><p><a href="${escapeHtml(stopUrl.toString())}">${escapeHtml(entry.unsubscribeLabel)}</a></p>` };
  };
}
