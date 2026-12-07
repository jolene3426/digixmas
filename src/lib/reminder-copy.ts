import { makeUnsubscribeToken } from './unsubscribe';

type Reminder = { code: string; kind: string; consentAt: string | null; language?: 'zh' | 'en'; recipient?: string; sender?: string };
type Entry = { subject: string; body: string; heading?: string; openLabel: string; unsubscribeLabel: string };
export type ReminderCopy = { subject: string; from: string; replyTo: string; text: string; html: string };
const kinds = ['sender_unbound', 'start', 'catchup', 'final'];
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/*
 * Copy that comes from REMINDER_COPY_JSON is authored with {recipient}/{sender} placeholders.
 * They are filled from the reminder before any escaping so a name can never inject markup,
 * and a missing name becomes an empty string instead of leaving braces in the delivered mail.
 */
export function fillPlaceholders(value: string, values: { recipient?: string; sender?: string }) {
  return value
    .replace(/\{recipient\}/g, values.recipient ?? '')
    .replace(/\{sender\}/g, values.sender ?? '');
}

/**
 * A sender name is embedded in a From header, so it may never carry newlines,
 * quotes or angle brackets. Extremely long names are truncated inside the renderer,
 * where the room left by the address itself is known.
 */
export function cleanSenderName(value: string) {
  return value.replace(/[\r\n]+/g, '').replace(/["'<>\\]/g, '').replace(/\s+/g, ' ').trim();
}

/** Plain-text and HTML are built from the same lines so their wording can never drift apart. */
export function splitCopyLines(body: string) {
  return body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

const renderPlainText = (lines: string[], footer: string[], unsubscribeLabel: string, stopUrl: string) =>
  [...lines.map(escapeHtml), '', ...footer.map(escapeHtml), '', `${unsubscribeLabel}: ${escapeHtml(stopUrl)}`].join('\n');

/** Requires explicitly configured copy for all reminder types; no draft is a default. */
export function createReminderRenderer(copyJson: string, origin: string, secret: string, mail: { from: string; replyTo?: string } = { from: '' }) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !secret) throw new Error('Invalid reminder configuration');
  const copy: Record<string, Entry> = JSON.parse(copyJson);
  if (!copy || typeof copy !== 'object') throw new Error('Reminder copy is incomplete');
  const text = (value: unknown) => typeof value === 'string' && value.trim() && value.length <= 2000;
  if (kinds.some(kind => !copy[kind] || ['subject', 'body', 'openLabel', 'unsubscribeLabel'].some(key => !text(copy[kind][key as keyof Entry])) || (copy[kind].heading !== undefined && !text(copy[kind].heading)))) throw new Error('Reminder copy is incomplete');
  return (reminder: Reminder): ReminderCopy => {
    const english = reminder.language === 'en';
    const entry = reminder.kind === 'recipient_confirm' ? {
      subject: english ? 'Got it! See you on December 19 🎄' : '收到！12 月 19 日見 🎄',
      heading: english ? `${reminder.recipient}, your gift is still being wrapped 🎁` : `${reminder.recipient}，你的禮物還在包裝中 🎁`,
      body: english
        ? `Hi ${reminder.recipient}, you're a little early! ${reminder.sender}'s Christmas surprise for you is still being wrapped 🎁\nNo worries, we'll send you a reminder on December 19, right when your first gift unlocks.\nNo peeking until then. See you soon!\n\nDigi Xmas team`
        : `嗨 ${reminder.recipient}，你來得太早啦～${reminder.sender} 為你準備的聖誕禮物還在包裝中 🎁\n沒問題，我們會在 12 月 19 日寫信提醒你，第一份驚喜一解鎖就叫你來拆。\n在那之前先別偷看喔，到時候見！\n\nDigi Xmas team`,
      openLabel: english ? 'Peek at my gift calendar' : '先去看看我的禮物日曆',
      unsubscribeLabel: english ? 'Unsubscribe' : '取消訂閱',
    } : copy[reminder.kind];
    if (!entry) throw new Error('Unknown reminder kind');
    // Copy loaded from REMINDER_COPY_JSON keeps its authored {recipient}/{sender} placeholders;
    // fill them with real names. The built-in recipient_confirm copy is already interpolated above.
    const resolved = reminder.kind === 'recipient_confirm' ? entry : {
      ...entry,
      subject: fillPlaceholders(entry.subject, reminder),
      body: fillPlaceholders(entry.body, reminder),
      ...(entry.heading !== undefined ? { heading: fillPlaceholders(entry.heading, reminder) } : {}),
      openLabel: fillPlaceholders(entry.openLabel, reminder),
    };
    // Every reminder kind shares one layout; a type without its own approved heading falls back to the subject.
    const heading = resolved.heading || resolved.subject;
    const openUrl = new URL(reminder.kind === 'sender_done' ? '/studio' : `/gift/${encodeURIComponent(reminder.code)}?from=email`, base);
    const token = makeUnsubscribeToken(reminder.code, reminder.consentAt, secret);
    const stopUrl = new URL('/api/gift/unsubscribe', base);
    stopUrl.searchParams.set('token', token);
    const openHref = escapeHtml(openUrl.toString());
    const stopHref = escapeHtml(stopUrl.toString());
    const paragraphs = splitCopyLines(resolved.body);
    const signature = paragraphs.length > 1 ? paragraphs.pop()! : '';
    const headingHtml = escapeHtml(heading);
    const html = [
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8f6f1" style="width:100%;margin:0;padding:0;border-collapse:collapse;background-color:#f8f6f1;">',
      '<tr><td align="center" style="padding:32px 16px;background-color:#f8f6f1;font-family:Arial,Helvetica,sans-serif;">',
      '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" align="center" style="width:100%;max-width:560px;margin:0 auto;border-collapse:collapse;">',
      '<tr><td align="center" style="padding:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;font-weight:bold;letter-spacing:1px;color:#a12f2b;">DigiXmas</td></tr>',
      `<tr><td align="center" style="padding:0 0 24px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.3;font-weight:bold;color:#63391f;">${headingHtml}</td></tr>`,
      ...paragraphs.map(line => `<tr><td align="center" style="padding:0 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:1.6;color:#63391f;">${escapeHtml(line)}</td></tr>`),
      '<tr><td align="center" style="padding:16px 0 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;border-collapse:collapse;">',
      `<tr><td align="center" bgcolor="#a12f2b" style="background-color:#a12f2b;border:2px solid #ffffff;border-radius:999px;padding:14px 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:20px;"><a href="${openHref}" style="display:inline-block;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:20px;text-decoration:none;">${escapeHtml(resolved.openLabel)}</a></td></tr>`,
      '</table></td></tr>',
      signature ? `<tr><td align="center" style="padding:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#63391f;">${escapeHtml(signature)}</td></tr>` : '',
      '<tr><td align="center" style="padding:8px 0 48px;height:48px;"></td></tr>',
      `<tr><td align="center" style="padding:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;"><a href="${stopHref}" style="color:#987e6c;font-size:12px;text-decoration:underline;">${escapeHtml(resolved.unsubscribeLabel)}</a></td></tr>`,
      '</table></td></tr></table>',
    ].filter(Boolean).join('');
    const senderName = cleanSenderName(String(reminder.sender ?? ''));
    const display = english ? (senderName ? `${senderName}'s Christmas gift` : 'DigiXmas gift') : (senderName ? `${senderName} 的聖誕禮物` : 'DigiXmas 聖誕禮物');
    // The address alone comes from RESEND_FROM; its display name is always ours, and a header stays under 200 characters.
    const fromAddress = ((/<([^>]*)>/.exec(mail.from)?.[1]) || mail.from).trim();
    const label = display.length + fromAddress.length + 3 > 200 ? `${display.slice(0, 40)}…` : display;
    return {
      subject: resolved.subject,
      from: `${label} <${fromAddress}>`,
      replyTo: mail.replyTo?.trim() || fromAddress,
      text: renderPlainText([heading, ...paragraphs], [signature].filter(Boolean), resolved.unsubscribeLabel, stopUrl.toString()),
      html,
    };
  };
}
