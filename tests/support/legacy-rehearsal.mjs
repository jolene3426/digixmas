import {createHash} from 'node:crypto';

// Local-only mapping rehearsal; this does not read or write a real database.
export function mapLegacyCalendar(calendar, gifts, progress, media=[], consents=[]) {
  if (calendar.status !== 'shared' || !calendar.receiver_binding_active) throw new Error('unsupported calendar state');
  if (!calendar.id || !calendar.sender_id || !calendar.share_token_hash || !calendar.created_at || !calendar.updated_at) throw new Error('missing calendar metadata');
  if (calendar.receiver_id === calendar.sender_id) throw new Error('invalid binding');
  if (Boolean(calendar.receiver_id) !== Boolean(calendar.bound_at)) throw new Error('incomplete binding');
  if (gifts.length !== 7 || new Set(gifts.map(g => g.gift_id)).size !== 7) throw new Error('invalid gifts');
  const byId = new Map(progress.map(p => [p.gift_id, p]));
  if (byId.size !== progress.length || progress.some(p => !gifts.some(g => g.gift_id === p.gift_id))) throw new Error('invalid progress');
  const mediaById = new Map(media.map(m => [m.id,m]));
  if (mediaById.size !== media.length || media.some(m => m.calendar_id !== calendar.id)) throw new Error('invalid media ownership');
  const legacyConsent = consents.map(c => {
    if (c.calendar_id !== calendar.id || !c.receiver_id || ![true,false,0,1].includes(c.consent)) throw new Error('invalid consent');
    return {receiverId:c.receiver_id,consent:Boolean(c.consent)};
  });
  const archive = [];
  function preserve(id,kind,role) {
    const m=mediaById.get(id);
    if (!m || !/^[A-Za-z0-9_-]{16,128}$/.test(id) || m.kind!==kind || !Buffer.isBuffer(m.bytes) || !m.bytes.length || !m.mime_type) throw new Error('invalid media');
    const entry={id,kind,role,contentType:m.mime_type,sha256:createHash('sha256').update(m.bytes).digest('hex'),bytes:Buffer.from(m.bytes)};
    archive.push(entry);return entry;
  }
  const days = gifts.map(g => {
    const match = /^2026-12-(19|2[0-5])$/.exec(g.gift_date ?? '');
    if (!match || !Number.isInteger(g.gift_id) || g.gift_id < 1 || g.gift_id > 7) throw new Error('invalid gift date');
    const details = typeof g.details === 'string' ? JSON.parse(g.details) : g.details;
    if (!details || !['letter','snow','ginger','photo','bear'].includes(details.kind)) throw new Error('unsupported kind');
    const kind=details.kind === 'photo'?'photo':details.kind === 'bear'?'audio':null;
    if (!kind && (g.image || g.audio || details.originalImage)) throw new Error('unexpected media');
    if (kind === 'photo' && (!g.image || g.audio || g.image===details.originalImage)) throw new Error('invalid photo');
    if (kind === 'audio' && (!g.audio || g.image || details.originalImage)) throw new Error('invalid audio');
    const file=kind?preserve(kind==='photo'?g.image:g.audio,kind,'gift'):null;
    if (details.originalImage) preserve(details.originalImage,'photo','original');
    const state = byId.get(g.gift_id);
    if (state?.hanging_at && !state?.opened_at) throw new Error('invalid progress');
    return {day:Number(match[1])-18,legacyId:g.gift_id,type:details.kind,style:g.theme || null,text:g.note || null,
      details:{signature:details.signature ?? '',caption:details.caption ?? '',frame:details.frame ?? null,dough:details.dough ?? '',theme:g.theme ?? '',legacyTitle:g.title ?? '',legacyLabel:g.label ?? ''},
      mediaId:file?.id ?? null,openedAt:state?.opened_at ?? null,hangingAt:state?.hanging_at ?? null};
  }).sort((a,b)=>a.day-b.day);
  if (days.some((g,i)=>g.day!==i+1)) throw new Error('invalid dates');
  const originalIds=new Set(archive.filter(file=>file.role==='original').map(file=>file.id));
  if (archive.some(file=>file.role==='gift' && originalIds.has(file.id))) throw new Error('original media exposed');
  return {legacyId:calendar.id,shareDigest:calendar.share_token_hash,sender:calendar.sender_id,receiver:calendar.receiver_id ?? null,
    boundAt:calendar.bound_at ?? null,recipientName:calendar.recipient_name,createdAt:calendar.created_at,lastUpdatedAt:calendar.updated_at,days,archive,legacyConsent,
    emailConsent:false,consentAt:null};
}
