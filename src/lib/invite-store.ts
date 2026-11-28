import {createHmac} from 'node:crypto';
import {isGiftCode} from './gift-code';
import {isValidTimeZone} from './progress';
import type {SubmissionDatabase} from './submission-store';

/** Resolving a link never binds it or returns gift content. */
export async function resolveInvite(db:SubmissionDatabase,token:string,email:string,timezone:string,legacySecret:string|undefined) {
  if (!token || token.length>128) return {status:400 as const,error:'invalid-token'};
  let rows:Record<string,unknown>[];
  if (isGiftCode(token)) {
    rows=await db.query('SELECT gift_code,sender_email,recipient_email FROM digixmas.gifts WHERE gift_code=$1 AND completed_at IS NOT NULL',[token]);
  } else {
    if (!legacySecret || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) return {status:404 as const,error:'not-found'};
    const digest=createHmac('sha256',legacySecret).update(`share:${token}`).digest('base64url');
    rows=await db.query('SELECT g.gift_code,g.sender_email,g.recipient_email FROM digixmas.legacy_share_aliases a JOIN digixmas.gifts g ON g.gift_code=a.gift_code WHERE a.share_digest=$1 AND g.completed_at IS NOT NULL',[digest]);
  }
  const row=rows[0];
  if (!row || typeof row.gift_code!=='string') return {status:404 as const,error:'not-found'};
  if (row.recipient_email && row.recipient_email!==email && row.sender_email!==email) return {status:409 as const,error:'not-bound'};
  const action = row.sender_email===email ? 'preview' as const : row.recipient_email===email ? 'enter' as const : 'claim' as const;
  return {status:200 as const,calendarId:row.gift_code,timezone:isValidTimeZone(timezone)?timezone:'',action};
}
