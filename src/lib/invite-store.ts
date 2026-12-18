import 'server-only';
import {createHmac} from 'node:crypto';
import {getProfile} from './account-store';
import {displayName} from './display-name';
import {isGiftCode} from './gift-code';
import {isValidTimeZone} from './progress';
import {isUnlockDisabled} from './polar-store';
import type {SubmissionDatabase} from './submission-store';

async function findInvite(db:SubmissionDatabase,token:string,legacySecret:string|undefined) {
  if (!token || token.length>128) return {status:400 as const,error:'invalid-token'};
  let rows:Record<string,unknown>[];
  if (isGiftCode(token)) {
    rows=await db.query("SELECT gift_code,sender_email,recipient_email,sender_name,to_jsonb(gifts)->>'allow_early_start' AS start_early FROM digixmas.gifts WHERE gift_code=$1 AND completed_at IS NOT NULL",[token]);
  } else {
    if (!legacySecret || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) return {status:404 as const,error:'not-found'};
    const digest=createHmac('sha256',legacySecret).update(`share:${token}`).digest('base64url');
    rows=await db.query("SELECT g.gift_code,g.sender_email,g.recipient_email,g.sender_name,to_jsonb(g)->>'allow_early_start' AS start_early FROM digixmas.legacy_share_aliases a JOIN digixmas.gifts g ON g.gift_code=a.gift_code WHERE a.share_digest=$1 AND g.completed_at IS NOT NULL",[digest]);
  }
  const row=rows[0];
  if (!row || typeof row.gift_code!=='string') return {status:404 as const,error:'not-found'};
  return {status:200 as const,row,calendarId:row.gift_code};
}

// The claim page can display the greeting label on an unclaimed share link.
export async function unclaimedInviteGreeting(db:SubmissionDatabase,token:string,legacySecret:string|undefined) {
  const result=await findInvite(db,token,legacySecret);
  if (result.status!==200 || result.row.recipient_email) return null;
  if (await isUnlockDisabled(db,result.calendarId)) return null;
  const { sender_name, sender_email, start_early } = result.row;
  const sender = displayName(sender_name)
    ?? (typeof sender_email === 'string' ? await getProfile(db, sender_email) : null);
  return { sender, startEarly: start_early === 'true' };
}

/** Resolving a link never binds it or returns gift content. */
export async function resolveInvite(db:SubmissionDatabase,token:string,email:string,timezone:string,legacySecret:string|undefined) {
  const result=await findInvite(db,token,legacySecret);
  if (result.status!==200) return result;
  const {row,calendarId}=result;
  // 全額退款停用的日曆在 invite 階段就擋下：寄件者不能 preview、未領取
  // 收件人不能 claim、已領取收件人不能 enter。回 404 比照連結不存在，
  // 不洩漏這份日曆曾經存在或退款狀態。
  if (await isUnlockDisabled(db,calendarId)) return {status:404 as const,error:'not-found'};
  if (row.recipient_email && row.recipient_email!==email && row.sender_email!==email) return {status:409 as const,error:'not-bound'};
  const action = row.sender_email===email ? 'preview' as const : row.recipient_email===email ? 'enter' as const : 'claim' as const;
  return {status:200 as const,calendarId,timezone:isValidTimeZone(timezone)?timezone:'',action};
}
