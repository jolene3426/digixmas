import { countdownLabel } from './countdown';
import { makeUnsubscribeToken } from './unsubscribe';

type Reminder = { early?: boolean; code: string; kind: string; consentAt: string | null; language?: 'zh' | 'en'; recipient?: string; sender?: string; day?: number; remaining?: number };
/**
 * Copy for one reminder kind. A REMINDER_COPY_JSON entry is either a single
 * template that uses {recipient}/{sender}/{N}/{X} placeholders, or an object
 * keyed by language ({zh, en}) so each recipient reads their own language.
 */
type Entry = { subject: string; body: string; heading?: string; openLabel: string; unsubscribeLabel: string };
type EntrySource = Entry | { zh: Entry; en: Entry };
type Placeholders = { recipient?: string; sender?: string; day?: number; remaining?: number };
export type ReminderCopy = { subject: string; from: string; replyTo: string; text: string; html: string };
const kinds = ['sender_unbound', 'start', 'catchup', 'final'];

/** 信件草稿 v2 的固定署名；不從文案 JSON 取，避免模板漏字就寄出無署名信件。 */
const signatureLine = 'DigiXmas Team';
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/*
 * Copy that comes from REMINDER_COPY_JSON is authored with {recipient}/{sender}/{N}/{X} placeholders.
 * They are filled from the reminder before any escaping so a name can never inject markup,
 * and a missing value becomes an empty string instead of leaving braces in the delivered mail.
 * {N} is the calendar day being announced; {X} is how many earlier boxes are still unopened.
 * 信件草稿 v2 註：如果同時有好幾天沒開，「第 {N} 天」改寫成「有 {X} 份」／"Day {N}" 改寫成 "{X}"。
 */
export function fillPlaceholders(value: string, values: Placeholders) {
  const missed = Number.isInteger(values.remaining) && (values.remaining as number) > 1;
  const text = missed
    // Several boxes were missed: the copy names a count instead of a single day.
    ? value.replace(/(第\s*\{N\}\s*天|Day\s*\{N\})/g, (match) => (match.startsWith('Day') ? '{X}' : '有 {X} 份'))
    : value;
  return text
    .replace(/\{recipient\}/g, values.recipient ?? '')
    .replace(/\{sender\}/g, values.sender ?? '')
    .replace(/\{N\}/g, Number.isInteger(values.day) ? String(values.day) : '')
    .replace(/\{X\}/g, Number.isInteger(values.remaining) ? String(values.remaining) : '');
}

/** Any leftover brace placeholder means copy was authored for a value we did not supply; never mail it. */
export function findLeftoverPlaceholders(value: string) {
  return value.match(/\{[A-Za-z0-9_]+\}/g) ?? [];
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

const renderPlainText = (
  lines: string[],
  footer: string[],
  unsubscribeLabel: string,
  stopUrl: string,
  openHref: string,
  openLabel: string,
  ctaIndex: number,
) => {
  const head = escapeHtml(lines[0]);
  const rest = lines.slice(1);
  const flow: string[] = [];
  rest.forEach((line, index) => {
    if (index === ctaIndex) flow.push(`${escapeHtml(openLabel)}: ${openHref}`, '');
    flow.push(escapeHtml(line));
  });
  if (ctaIndex >= rest.length) flow.push(`${escapeHtml(openLabel)}: ${openHref}`, '');
  return [head, '', ...flow, '', ...footer.map(escapeHtml), '', `${unsubscribeLabel}: ${escapeHtml(stopUrl)}`].join('\n');
};

const isLanguagePair = (value: unknown): value is { zh: Entry; en: Entry } =>
  Boolean(value) && typeof value === 'object' && 'zh' in (value as object) && 'en' in (value as object);

/** Built-in confirmation copy, kept verbatim from 信件草稿 v2（2026/12/06）① 提醒設定確認信. */
const ctaMarker = '{cta}';
const confirmationEntry = (english: boolean, reminder: Reminder, values: Placeholders): Entry => ({
  subject: english ? 'Got it! See you on Dec. 19th! 🎄' : '收到！12 月 19 日見！🎄',
  body: english
    ? `Hi ${values.recipient},\nYour Christmas surprise from ${values.sender} is safe and sound! 🎁\nYou'll receive an email reminder on December 19 when it's time to unwrap your first gift.\n{cta}\nSee you then!`
    : `嗨 ${values.recipient}，\n${values.sender} 為你準備的聖誕驚喜，已經好好收著了 🎁\n12 月 19 日那天我們會寄信提醒你，第一份禮物就可以拆開囉。\n{cta}\n到時候見！`,
  openLabel: english ? 'Peek at my Christmas workshop' : '偷看一下我的聖誕工作坊',
  unsubscribeLabel: english ? 'Unsubscribe' : '取消訂閱',
});

/**
 * 信件裡的中文字型（手寫體）。只有支援 webfont 的客戶端（Apple Mail 等）會用到，
 * Gmail／Outlook 會直接落到後面的 fallback，所以宣告本身不會弄壞任何一封信。
 */
const zhDisplayFont = "'LXGW Marker Gothic', 'Huninn'";
const enDisplayFont = "'Comic CAT', 'Manrope'";
/** 內文字型：中文用 Huninn、英文用 Manrope，後面都掛 Arial 當保險。 */
const zhBodyFont = "'Huninn', Arial, Helvetica, sans-serif";
const enBodyFont = "'Manrope', Arial, Helvetica, sans-serif";
/** 標題字型堆疊，沒有 webfont 時退回 Arial，不要讓標題變成 Times。 */
const zhTitleStack = `${zhDisplayFont}, Arial, Helvetica, sans-serif`;
const enTitleStack = `${enDisplayFont}, Arial, Helvetica, sans-serif`;

/** 標題與按鈕用品牌字型；宣告了但客戶端不支援時會自動落到 Arial。 */
const fontFaceHtml = (origin: string) => {
  const base = origin.replace(/\/$/, '');
  return `<style type="text/css">`
    + `@font-face{font-family:'LXGW Marker Gothic';src:url('${base}/fonts/LXGWMarkerGothic.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap;}`
    + `@font-face{font-family:'Huninn';src:url('${base}/fonts/Huninn.woff2') format('woff2');font-weight:400;font-style:normal;font-display:swap;}`
    + `@font-face{font-family:'Comic CAT';src:url('${base}/fonts/Comic_CAT.otf') format('opentype');font-weight:400;font-style:normal;font-display:swap;}`
    + `@font-face{font-family:'Manrope';src:url('${base}/fonts/Manrope.woff2') format('woff2');font-weight:200 800;font-style:normal;font-display:swap;}`
    + `</style>`;
};

/** Requires explicitly configured copy for all reminder types; no draft is a default. */
export function createReminderRenderer(copyJson: string, origin: string, secret: string, mail: { from: string; replyTo?: string } = { from: '' }) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash || !secret) throw new Error('Invalid reminder configuration');
  const copy: Record<string, EntrySource> = JSON.parse(copyJson);
  if (!copy || typeof copy !== 'object') throw new Error('Reminder copy is incomplete');
  const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.length <= 2000;
  const complete = (entry: unknown) => Boolean(entry) && typeof entry === 'object'
    && ['subject', 'body', 'openLabel', 'unsubscribeLabel'].every(key => text((entry as Entry)[key as keyof Entry]))
    && ((entry as Entry).heading === undefined || text((entry as Entry).heading));
  if (kinds.some(kind => !copy[kind] || !(isLanguagePair(copy[kind]) ? complete(copy[kind].zh) && complete(copy[kind].en) : complete(copy[kind])))) throw new Error('Reminder copy is incomplete');
  return (reminder: Reminder): ReminderCopy => {
    const english = reminder.language === 'en';
    const values: Placeholders = {
      recipient: reminder.recipient ?? '',
      sender: reminder.sender ?? '',
      day: reminder.day,
      remaining: reminder.remaining,
    };
    const raw = copy[reminder.kind];
    // sender_unbound is read by the sender, so it follows the sender's language rather than the recipient's.
    let authored: Entry | undefined;
    if (reminder.kind === 'recipient_confirm') authored = confirmationEntry(english, reminder, values);
    else if (raw) authored = isLanguagePair(raw) ? raw[english ? 'en' : 'zh'] : raw;
    if (reminder.early && reminder.kind === "recipient_confirm") {
      authored = {
        subject: english ? "Your countdown reminders are on!" : "倒數提醒已開啟！",
        body: english ? "D-6 · Your first gift is ready. We'll remind you if you miss a gift.\n{cta}"
          : "D-6 · 今天可以拆第一份禮物囉！如果忘了拆，我們會寄信提醒你。\n{cta}",
        openLabel: english ? "Visit my workshop" : "回到我的工作坊",
        unsubscribeLabel: english ? "Unsubscribe" : "取消訂閱",
      };
    }
    if (reminder.early && authored && reminder.day && ["start", "catchup", "final"].includes(reminder.kind)) {
      const label = countdownLabel(reminder.day);
      const line = reminder.kind === "final"
        ? (english ? "Your last gift is ready!" : "最後一份禮物等著你！")
        : reminder.kind === "catchup"
          ? (english ? "You have a gift waiting to be opened." : "還有沒拆的禮物等著你！")
          : (english ? "Your first gift is ready!" : "第一份禮物可以拆囉！");
      authored = {
        subject: label + " · " + line, heading: label,
        body: label + " · " + line + "\n{cta}",
        openLabel: english ? "Open my gifts" : "拆禮物",
        unsubscribeLabel: english ? "Unsubscribe" : "取消訂閱",
      };
    }
    if (!authored) throw new Error('Unknown reminder kind');
    const resolved = reminder.kind === 'recipient_confirm' ? authored : {
      ...authored,
      subject: fillPlaceholders(authored.subject, values),
      body: fillPlaceholders(authored.body, values),
      ...(authored.heading !== undefined ? { heading: fillPlaceholders(authored.heading, values) } : {}),
      openLabel: fillPlaceholders(authored.openLabel, values),
    };
    // Mailing an unfilled {name} is worse than failing loudly here, where the caller can mark the row unknown.
    // {cta} is a layout marker, not a value to fill, so it is removed before the leftover check.
    const leftovers = [resolved.subject, resolved.heading ?? '', resolved.body, resolved.openLabel]
      .map(value => value.split(ctaMarker).join(''))
      .flatMap(findLeftoverPlaceholders);
    if (leftovers.length) throw new Error(`Unfilled reminder placeholder: ${Array.from(new Set(leftovers)).join(',')}`);
    // Every reminder kind shares one layout; a type without its own approved heading falls back to the subject.
    const heading = resolved.heading || resolved.subject;
    // The confirmation mail is read by a recipient who cannot open the calendar yet, so its button
    // returns them to their own workshop instead of a locked gate. sender_done belongs to the sender.
    const openPath = reminder.kind === 'sender_done' || reminder.kind === 'recipient_confirm'
      ? '/studio'
      : `/gift/${encodeURIComponent(reminder.code)}?from=email`;
    const openUrl = new URL(openPath, base);
    const token = makeUnsubscribeToken(reminder.code, reminder.consentAt, secret);
    const stopUrl = new URL('/api/gift/unsubscribe', base);
    stopUrl.searchParams.set('token', token);
    const openHref = escapeHtml(openUrl.toString());
    const stopHref = escapeHtml(stopUrl.toString());
    const allLines = splitCopyLines(resolved.body);
    // The signature is never copy-controlled: every mail signs off the same way. If a draft already
    // ends with a signature line we drop it and re-add ours, so no mail can ship unsigned or doubled.
    const lastLine = allLines[allLines.length - 1] ?? '';
    const signedByDraft = /^\s*Digi\s*Xmas\s+Team\s*$/i.test(lastLine);
    const bodyLines = signedByDraft ? allLines.slice(0, -1) : allLines;
    const ctaMark = bodyLines.findIndex(line => line === ctaMarker);
    // Every mail keeps one button. An author-placed {cta} line decides where it sits in the reading
    // order; without one it stays after the copy, which is right when the copy already leads to it.
    const usesCtaMarker = ctaMark >= 0;
    const paragraphs = usesCtaMarker ? bodyLines.filter(line => line !== ctaMarker) : bodyLines;
    const ctaIndex = usesCtaMarker ? ctaMark : paragraphs.length;
    // Brand fonts are declared per language. Clients that ignore webfonts fall back to the Arial
    // family already named last in each stack, so the mail degrades to plain system type.
    const titleFont = english ? enTitleStack : zhTitleStack;
    const bodyFont = english ? enBodyFont : zhBodyFont;
    // Two nested cells: the outer one paints the 2px white seam, the inner one fills wine red.
    // A border on a single cell is dropped by Gmail and Outlook, so the seam must be its own element.
    const buttonHtml = `<tr><td align="center" style="padding:16px 0 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;border-collapse:separate;">`
      + `<tr><td align="center" bgcolor="#ffffff" data-digixmas-cta="1" style="background-color:#ffffff;border-radius:999px;padding:2px;">`
      + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>`
      + `<td align="center" bgcolor="#a12f2b" style="background-color:#a12f2b;border-radius:999px;padding:12px 30px;font-family:${bodyFont};font-size:16px;font-weight:bold;line-height:20px;"><a href="${openHref}" style="display:inline-block;color:#ffffff;font-family:${bodyFont};font-size:16px;font-weight:bold;line-height:20px;text-decoration:none;">${escapeHtml(resolved.openLabel)}</a></td>`
      + '</tr></table></td></tr></table></td></tr>';
    // Splicing the same button markup in at one position keeps HTML and plain text in the same order.
    const orderedBlocks: string[] = [];
    paragraphs.forEach((line, index) => {
      if (index === ctaIndex) orderedBlocks.push('cta');
      orderedBlocks.push(`p:${line}`);
    });
    if (ctaIndex >= paragraphs.length) orderedBlocks.push('cta');
    const signature = signatureLine;
    const headingHtml = escapeHtml(heading);
    const html = [
      // The @font-face block is additive: clients that strip <style> simply keep the Arial fallback.
      fontFaceHtml(origin),
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8f6f1" style="width:100%;margin:0;padding:0;border-collapse:collapse;background-color:#f8f6f1;">',
      '<tr><td align="center" style="padding:32px 16px;background-color:#f8f6f1;font-family:' + bodyFont + ';">',
      '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" align="center" style="width:100%;max-width:560px;margin:0 auto;border-collapse:collapse;">',
      '<tr><td align="center" style="padding:0 0 24px;font-family:' + bodyFont + ';font-size:13px;line-height:20px;font-weight:bold;letter-spacing:1px;color:#a12f2b;">DigiXmas</td></tr>',
      `<tr><td align="center" style="padding:0 0 24px;font-family:${titleFont};font-size:28px;line-height:1.3;font-weight:bold;color:#63391f;word-break:keep-all;overflow-wrap:break-word;">${headingHtml}</td></tr>`,
      ...orderedBlocks.map(block => (block === 'cta'
        ? buttonHtml
        : `<tr><td align="center" style="padding:0 0 16px;font-family:${bodyFont};font-size:17px;line-height:1.6;color:#63391f;">${escapeHtml(block.slice(2))}</td></tr>`)),
      signature ? `<tr><td align="center" style="padding:0 0 8px;font-family:${bodyFont};font-size:15px;line-height:1.5;color:#63391f;">${escapeHtml(signature)}</td></tr>` : '',
      '<tr><td align="center" style="padding:8px 0 48px;height:48px;"></td></tr>',
      `<tr><td align="center" style="padding:0;font-family:${bodyFont};font-size:12px;line-height:18px;"><a href="${stopHref}" style="color:#987e6c;font-size:12px;text-decoration:underline;">${escapeHtml(resolved.unsubscribeLabel)}</a></td></tr>`,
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
      text: renderPlainText([heading, ...paragraphs], [signature].filter(Boolean), resolved.unsubscribeLabel, stopUrl.toString(), openHref, resolved.openLabel, ctaIndex),
      html,
    };
  };
}
