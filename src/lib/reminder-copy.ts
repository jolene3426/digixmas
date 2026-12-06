import { makeUnsubscribeToken } from './unsubscribe';

type Reminder = { code: string; kind: string; consentAt: string | null; language?: 'zh' | 'en'; recipient?: string; sender?: string };
type Entry = { subject: string; body: string; openLabel: string; unsubscribeLabel: string };
const kinds = ['sender_unbound', 'start', 'catchup', 'final'];
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Requires explicitly configured copy for all reminder types; no draft is a default. */
export function createReminderRenderer(copyJson: string, origin: string, secret: string) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !secret) throw new Error('Invalid reminder configuration');
  const copy: Record<string, Entry> = JSON.parse(copyJson);
  if (!copy || typeof copy !== 'object' || kinds.some(kind => !copy[kind] || ['subject', 'body', 'openLabel', 'unsubscribeLabel'].some(key => typeof copy[kind][key as keyof Entry] !== 'string' || !copy[kind][key as keyof Entry].trim() || copy[kind][key as keyof Entry].length > 2000))) throw new Error('Reminder copy is incomplete');
  return (reminder: Reminder) => {
    const entry = reminder.kind === 'recipient_confirm' ? (reminder.language === 'en' ? {
      subject: 'Got it! See you on December 19 🎄',
      body: `Hi ${reminder.recipient}, you're a little early! ${reminder.sender}'s Christmas surprise for you is still being wrapped 🎁\nNo worries, we'll send you a reminder on December 19, right when your first gift unlocks.\nNo peeking until then. See you soon!\n\nDigi Xmas team`,
      openLabel: 'Peek at my gift calendar', unsubscribeLabel: 'Unsubscribe',
    } : {
      subject: '收到！12 月 19 日見 🎄',
      body: `嗨 ${reminder.recipient}，你來得太早啦～${reminder.sender} 為你準備的聖誕禮物還在包裝中 🎁\n沒問題，我們會在 12 月 19 日寫信提醒你，第一份驚喜一解鎖就叫你來拆。\n在那之前先別偷看喔，到時候見！\n\nDigi Xmas team`,
      openLabel: '先去看看我的禮物日曆', unsubscribeLabel: '取消訂閱',
    }) : copy[reminder.kind];
    if (!entry) throw new Error('Unknown reminder kind');
    const openUrl = new URL(reminder.kind === 'sender_done' ? '/studio' : `/gift/${encodeURIComponent(reminder.code)}?from=email`, base);
    const token = makeUnsubscribeToken(reminder.code, reminder.consentAt, secret);
    const stopUrl = new URL('/api/gift/unsubscribe', base);
    stopUrl.searchParams.set('token', token);
    return { subject: entry.subject, html: `<p>${escapeHtml(entry.body).replace(/\n/g, '<br>')}</p><p><a href="${escapeHtml(openUrl.toString())}">${escapeHtml(entry.openLabel)}</a></p><p><a href="${escapeHtml(stopUrl.toString())}">${escapeHtml(entry.unsubscribeLabel)}</a></p>` };
  };
}
