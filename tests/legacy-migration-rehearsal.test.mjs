import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import sharp from 'sharp';
import {mapLegacyCalendar} from './support/legacy-rehearsal.mjs';
import {resolveInvite} from '../src/lib/invite-store.ts';
import {authorizedMediaPath} from '../src/lib/media-access.ts';
import {validatePhoto} from '../src/lib/photo-validation.ts';
import {validateRecording} from '../src/lib/audio-validation.ts';
import {recipientDays} from '../src/lib/recipient-view.ts';

const calendar={id:'fake-uuid',sender_id:'sender@example.test',receiver_id:'recipient@example.test',bound_at:'2026-12-19T00:00:00Z',recipient_name:'Recipient',share_token_hash:'fake-digest',status:'shared',receiver_binding_active:true,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-02T00:00:00Z'};
const gifts=Array.from({length:7},(_,i)=>({gift_id:i+1,gift_date:`2026-12-${25-i}`,details:{kind:'letter',signature:'S'},note:`note-${i+1}`,title:`title-${i+1}`,label:`label-${i+1}`,theme:'red',image:'',audio:''}));
const progress=[{gift_id:7,opened_at:'2026-12-19T12:00:00Z',hanging_at:'2026-12-19T13:00:00Z'}];

test('local legacy rehearsal maps content and progress by original date, preserving binding and share digest',()=>{
  const mapped=mapLegacyCalendar(calendar,gifts,progress);
  assert.equal(mapped.shareDigest,calendar.share_token_hash);assert.equal(mapped.receiver,calendar.receiver_id);
  assert.equal(mapped.days[0].day,1);assert.equal(mapped.days[0].legacyId,7);assert.equal(mapped.days[0].text,'note-7');
  assert.equal(mapped.days[0].details.legacyTitle,'title-7');assert.equal(mapped.days[0].openedAt,progress[0].opened_at);
  assert.equal(mapped.days[0].hangingAt,progress[0].hanging_at);assert.equal(mapped.days[6].text,'note-1');
  const response=recipientDays(mapped.days.map(d=>({day:d.day,type:d.type,style:d.style,hung_date:d.hangingAt})),mapped.days.map(d=>({day:d.day,text:d.text,media_url:null,details:d.details})),{opens:mapped.days.map(d=>({day:d.day,opened_at:d.openedAt})),hung:[]},new Date('2026-12-20T04:00:00Z'),'Asia/Taipei',false);
  assert.equal(response[0].date,'2026-12-19');assert.equal(response[0].details.legacyTitle,'title-7');assert.equal(response[0].details.legacyLabel,'label-7');
  assert.equal(response[2].date,'2026-12-21');assert.equal(response[2].details,null);assert.equal(response[2].text,null);
});

test('local legacy rehearsal refuses drafts, disabled bindings, incomplete dates, media and orphan progress',()=>{
  assert.throws(()=>mapLegacyCalendar({...calendar,status:'draft'},gifts,progress));
  assert.throws(()=>mapLegacyCalendar({...calendar,receiver_binding_active:false},gifts,progress));
  assert.throws(()=>mapLegacyCalendar(calendar,[...gifts.slice(0,6),{...gifts[6],gift_date:gifts[0].gift_date}],progress));
  assert.throws(()=>mapLegacyCalendar(calendar,[...gifts.slice(0,6),{...gifts[6],image:'fake-media'}],progress));
  assert.throws(()=>mapLegacyCalendar(calendar,gifts,[{gift_id:8,opened_at:'2026-12-19T12:00:00Z'}]));
});

test('synthetic legacy alias resolves to the mapped calendar and its bound account after date reorder',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const f of ['001_init.sql','003_fix_gift_code_check.sql','005_submission_state.sql','015_progress_timestamps.sql','016_legacy_share_aliases.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${f}`,import.meta.url),'utf8'));
  const token='A'.repeat(43),secret='fake-secret',digest=createHmac('sha256',secret).update(`share:${token}`).digest('base64url');
  const mapped=mapLegacyCalendar({...calendar,share_token_hash:digest},gifts,progress),code='abcdefghijk2';
  await db.query('INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,bound_date,completed_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)',[code,mapped.sender,mapped.receiver,'2026-12-19','2026-12-02T00:00:00Z',mapped.createdAt]);
  await db.query('INSERT INTO digixmas.legacy_share_aliases (legacy_calendar_id,share_digest,gift_code) VALUES ($1,$2,$3)',[mapped.legacyId,mapped.shareDigest,code]);
  for(const d of mapped.days){
    await db.query('INSERT INTO digixmas.gift_days (gift_code,day,type,style,hung_date,hung_at) VALUES ($1,$2,$3,$4,$5,$6)',[code,d.day,d.type,d.style,d.hangingAt?'2026-12-19':null,d.hangingAt]);
    await db.query('INSERT INTO digixmas.gift_content (gift_code,day,text,details) VALUES ($1,$2,$3,$4::jsonb)',[code,d.day,d.text,JSON.stringify(d.details)]);
    await db.query('INSERT INTO digixmas.opens (gift_code,day,opened_date,opened_at) VALUES ($1,$2,$3,$4)',[code,d.day,d.openedAt?'2026-12-19':null,d.openedAt]);
  }
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  assert.equal((await resolveInvite(client,token,mapped.receiver,'Asia/Taipei',secret)).calendarId,code);
  assert.equal((await resolveInvite(client,token,'other@example.test','Asia/Taipei',secret)).status,409);
  assert.equal((await resolveInvite(client,token,mapped.sender,'Asia/Taipei',secret)).action,'preview');
  assert.equal((await resolveInvite(client,token,mapped.receiver,'Asia/Taipei',undefined)).status,404);
  assert.equal((await resolveInvite(client,token,mapped.receiver,'Asia/Taipei','wrong-fake-secret')).status,404);
  assert.equal((await resolveInvite(client,'B'.repeat(43),mapped.receiver,'Asia/Taipei',secret)).status,404);
  assert.equal((await db.query('SELECT recipient_email FROM digixmas.gifts WHERE gift_code=$1',[code])).rows[0].recipient_email,mapped.receiver);
  const [row]=(await db.query('SELECT c.text,o.opened_at,d.hung_at FROM digixmas.gift_content c JOIN digixmas.opens o USING(gift_code,day) JOIN digixmas.gift_days d USING(gift_code,day) WHERE c.gift_code=$1 AND c.day=1',[code])).rows;
  assert.equal(row.text,'note-7');assert.equal(new Date(row.opened_at).toISOString(),'2026-12-19T12:00:00.000Z');assert.equal(new Date(row.hung_at).toISOString(),'2026-12-19T13:00:00.000Z');
});

test('synthetic old media stays private and old consent is preserved without enabling mail',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const f of ['001_init.sql','003_fix_gift_code_check.sql','005_submission_state.sql','006_private_media.sql','008_media_digest.sql','012_media_retention.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${f}`,import.meta.url),'utf8'));
  const picture=await sharp({create:{width:2,height:2,channels:3,background:'#334455'}}).png().toBuffer();
  const wav=Buffer.alloc(8044);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(8000,40);
  assert.equal(await validatePhoto(picture,'image/png'),true);assert.equal(await validateRecording(wav,'audio/wav'),true);
  const photo='fake-photo-01234567890',original='fake-original-12345678',audio='fake-audio-01234567890';
  const oldMedia=[{id:photo,kind:'photo',mime_type:'image/png',bytes:picture},{id:original,kind:'photo',mime_type:'image/png',bytes:picture},{id:audio,kind:'audio',mime_type:'audio/wav',bytes:wav}].map(m=>({...m,calendar_id:calendar.id}));
  const oldGifts=gifts.map(g=>g.gift_id===5?{...g,image:photo,details:{kind:'photo',originalImage:original,caption:'fake-caption'}}:g.gift_id===6?{...g,audio,details:{kind:'bear'}}:g);
  const consent=[{calendar_id:calendar.id,receiver_id:calendar.receiver_id,consent:1},{calendar_id:calendar.id,receiver_id:'previous@example.test',consent:0}];
  const mapped=mapLegacyCalendar(calendar,oldGifts,progress,oldMedia,consent),code='abcdefghijk2';
  assert.deepEqual(mapped.legacyConsent,[{receiverId:calendar.receiver_id,consent:true},{receiverId:'previous@example.test',consent:false}]);
  assert.equal(mapped.emailConsent,false);assert.equal(mapped.consentAt,null);
  assert.deepEqual(mapped.archive.find(x=>x.id===original).bytes,picture);
  assert.equal(mapped.archive.find(x=>x.id===original).role,'original');
  assert.equal(JSON.stringify(mapped.days).includes(original),false);
  assert.throws(()=>mapLegacyCalendar(calendar,oldGifts,progress,oldMedia.filter(m=>m.id!==photo),consent));
  assert.throws(()=>mapLegacyCalendar(calendar,oldGifts,progress,oldMedia.map(m=>m.id===photo?{...m,calendar_id:'other'}:m),consent));
  await db.query("INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,completed_at) VALUES ($1,$2,$3,now())",[code,mapped.sender,mapped.receiver]);
  await db.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,$2,'succeeded')",[code,mapped.sender]);
  await db.query("INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,'Asia/Taipei',false,null)",[code]);
  const privateObjects=new Map();
  for(const day of mapped.days.filter(d=>d.mediaId)) {
    const file=mapped.archive.find(m=>m.id===day.mediaId),path=`digixmas/${code}/${file.id}`;
    privateObjects.set(path,Buffer.from(file.bytes));
    await db.query("INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status,size_bytes,sha256) VALUES ($1,$2,$3,$4,$5,'ready',$6,$7)",[file.id,code,mapped.sender,file.kind,file.contentType,file.bytes.length,file.sha256]);
    await db.query('INSERT INTO digixmas.gift_content (gift_code,day,media_url) VALUES ($1,$2,$3)',[code,day.day,`media:${file.id}`]);
  }
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows},now=new Date('2026-12-20T04:00:00Z');
  const audioPath=await authorizedMediaPath(client,code,2,mapped.receiver,now);
  assert.deepEqual(privateObjects.get(audioPath),wav);
  assert.equal(await authorizedMediaPath(client,code,3,mapped.receiver,now),null);
  assert.equal(await authorizedMediaPath(client,code,2,'other@example.test',now),null);
  assert.equal(await authorizedMediaPath(client,code,2,mapped.sender,now),null);
  assert.equal(await authorizedMediaPath(client,code,3,mapped.receiver,new Date('2027-01-31T16:00:00Z')),null);
});
