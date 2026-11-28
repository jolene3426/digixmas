import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {mapLegacyCalendar} from './legacy-rehearsal.mjs';
import {isGiftCode} from '../../src/lib/gift-code.ts';
import {isValidTimeZone} from '../../src/lib/progress.ts';
import {validatePhoto} from '../../src/lib/photo-validation.ts';
import {validateRecording} from '../../src/lib/audio-validation.ts';
import {MAX_AUDIO_BYTES,MAX_MEDIA_BYTES} from '../../src/lib/submission-media.ts';

// Uses only a newly created local test directory; never accepts a database URL.
export async function createLocalLegacyImport(existingDirectory) {
  const prefix=join(tmpdir(),'digixmas-legacy-rehearsal-');
  const root=existingDirectory?resolve(existingDirectory):mkdtempSync(prefix);
  if(!root.startsWith(prefix)||root.slice(prefix.length).includes('/'))throw new Error('invalid rehearsal directory');
  const marker=join(root,'test-only-marker');
  if(existingDirectory && !existsSync(marker))throw new Error('not a rehearsal directory');
  if(!existingDirectory)writeFileSync(marker,'synthetic-data-only\n',{flag:'wx'});
  const objectDir=join(root,'fake-objects');mkdirSync(objectDir,{recursive:true});
  const fileFor=key=>join(objectDir,createHash('sha256').update(key).digest('hex'));
  const objects={get:key=>{const path=fileFor(key);return existsSync(path)?readFileSync(path):undefined;},set:(key,value)=>writeFileSync(fileFor(key),value,{flag:'wx'}),get size(){return readdirSync(objectDir).length;}};
  const db=new PGlite(join(root,'db'));
  const initialized=(await db.query("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='local_rehearsal') AS exists")).rows[0].exists;
  if(!initialized){
    for(const name of ['001_init.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','005_submission_state.sql','006_private_media.sql','008_media_digest.sql','012_media_retention.sql','015_progress_timestamps.sql','016_legacy_share_aliases.sql']) await db.exec(readFileSync(new URL(`../../db/migrations/${name}`,import.meta.url),'utf8'));
    await db.exec('CREATE SCHEMA local_rehearsal; CREATE TABLE local_rehearsal.attempts (legacy_id text PRIMARY KEY, code text UNIQUE NOT NULL, fingerprint text NOT NULL); CREATE TABLE local_rehearsal.imports (legacy_id text PRIMARY KEY, code text UNIQUE NOT NULL, fingerprint text NOT NULL); CREATE TABLE local_rehearsal.consents (legacy_id text NOT NULL, receiver_id text NOT NULL, consent boolean NOT NULL, PRIMARY KEY (legacy_id,receiver_id));');
  }
  const localDate=(value,zone)=>{
    if (!value) return null;
    const date=new Date(value);if(!Number.isFinite(date.getTime()))throw new Error('invalid timestamp');
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
    return ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-');
  };
  async function run({calendar,gifts,progress,media,consents,code,timezone,publishedAt,interruptAfterStage=false,interruptInTransaction=false}) {
    if (!isGiftCode(code)||!isValidTimeZone(timezone)||!Number.isFinite(Date.parse(publishedAt))) throw new Error('invalid import metadata');
    const mapped=mapLegacyCalendar(calendar,gifts,progress,media,consents);
    const fingerprint=createHash('sha256').update(JSON.stringify({calendar,gifts,progress,media,consents,code,timezone,publishedAt})).digest('hex');
    const existing=(await db.query('SELECT code,fingerprint FROM local_rehearsal.imports WHERE legacy_id=$1',[mapped.legacyId])).rows[0];
    if(existing&&(existing.code!==code||existing.fingerprint!==fingerprint))throw new Error('import conflict');
    for(const file of mapped.archive){
      const valid=file.kind==='photo'?file.bytes.length<=MAX_MEDIA_BYTES && await validatePhoto(file.bytes,file.contentType):file.bytes.length<=MAX_AUDIO_BYTES && await validateRecording(file.bytes,file.contentType);
      if (!valid) throw new Error('invalid media content');
    }
    await db.query('INSERT INTO local_rehearsal.attempts (legacy_id,code,fingerprint) VALUES ($1,$2,$3) ON CONFLICT (legacy_id) DO NOTHING',[mapped.legacyId,code,fingerprint]);
    const attempt=(await db.query('SELECT code,fingerprint FROM local_rehearsal.attempts WHERE legacy_id=$1',[mapped.legacyId])).rows[0];
    if(attempt.code!==code||attempt.fingerprint!==fingerprint)throw new Error('import conflict');
    for(const file of mapped.archive){
      const key=file.role==='gift'?`digixmas/${code}/${file.id}`:`private-archive/${mapped.legacyId}/${file.id}`;
      const previous=objects.get(key);
      if(previous&&!previous.equals(file.bytes))throw new Error('media conflict');
      if(!previous)objects.set(key,Buffer.from(file.bytes));
    }
    if(interruptAfterStage)throw new Error('simulated interruption');
    return db.transaction(async tx=>{
      const old=(await tx.query('SELECT code,fingerprint FROM local_rehearsal.imports WHERE legacy_id=$1',[mapped.legacyId])).rows[0];
      if(old){if(old.code!==code||old.fingerprint!==fingerprint)throw new Error('import conflict');return 'already-imported';}
      await tx.query('INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,recipient_name,bound_date,completed_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',[code,mapped.sender,mapped.receiver,mapped.recipientName,localDate(mapped.boundAt,timezone),publishedAt,mapped.createdAt]);
      if(interruptInTransaction)throw new Error('simulated transaction failure');
      await tx.query("INSERT INTO digixmas.submissions (gift_code,sender_email,status) VALUES ($1,$2,'succeeded')",[code,mapped.sender]);
      await tx.query('INSERT INTO digixmas.recipient_settings (gift_code,timezone,email_consent,consent_at) VALUES ($1,$2,false,null)',[code,timezone]);
      for(const consent of mapped.legacyConsent) await tx.query('INSERT INTO local_rehearsal.consents (legacy_id,receiver_id,consent) VALUES ($1,$2,$3)',[mapped.legacyId,consent.receiverId,consent.consent]);
      for(const file of mapped.archive.filter(x=>x.role==='gift')) await tx.query("INSERT INTO digixmas.submission_media (media_id,gift_code,sender_email,kind,content_type,status,size_bytes,sha256) VALUES ($1,$2,$3,$4,$5,'ready',$6,$7)",[file.id,code,mapped.sender,file.kind,file.contentType,file.bytes.length,file.sha256]);
      for(const day of mapped.days){
        await tx.query('INSERT INTO digixmas.gift_days (gift_code,day,type,style,hung_date,hung_at) VALUES ($1,$2,$3,$4,$5,$6)',[code,day.day,day.type,day.style,localDate(day.hangingAt,timezone),day.hangingAt]);
        await tx.query('INSERT INTO digixmas.gift_content (gift_code,day,text,media_url,details) VALUES ($1,$2,$3,$4,$5::jsonb)',[code,day.day,day.text,day.mediaId?`media:${day.mediaId}`:null,JSON.stringify(day.details)]);
        await tx.query('INSERT INTO digixmas.opens (gift_code,day,opened_date,opened_at) VALUES ($1,$2,$3,$4)',[code,day.day,localDate(day.openedAt,timezone),day.openedAt]);
      }
      await tx.query('INSERT INTO digixmas.legacy_share_aliases (legacy_calendar_id,share_digest,gift_code) VALUES ($1,$2,$3)',[mapped.legacyId,mapped.shareDigest,code]);
      await tx.query('INSERT INTO local_rehearsal.imports (legacy_id,code,fingerprint) VALUES ($1,$2,$3)',[mapped.legacyId,code,fingerprint]);
      return 'imported';
    });
  }
  return {db,objects,run,directory:root,close:()=>db.close()};
}
