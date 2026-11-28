import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {createLocalLegacyImport} from './support/legacy-import-local.mjs';
import {readLocalLegacyFixture} from './support/legacy-source-local.mjs';
import {resolveInvite} from '../src/lib/invite-store.ts';
import {authorizedMediaPath} from '../src/lib/media-access.ts';

async function fixture(){
  const token='A'.repeat(43),secret='only-fake-secret',photo='fake-photo-01234567890',original='fake-original-12345678',audio='fake-audio-01234567890';
  const calendar={id:'only-fake-calendar',sender_id:'sender@example.test',receiver_id:'bob@example.test',bound_at:'2026-12-19T12:00:00Z',recipient_name:'Bob',share_token_hash:createHmac('sha256',secret).update(`share:${token}`).digest('base64url'),status:'shared',receiver_binding_active:true,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-04T00:00:00Z'};
  const png=await sharp({create:{width:2,height:2,channels:3,background:'#123456'}}).png().toBuffer();
  const wav=Buffer.alloc(8044);wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(8000,40);
  const gifts=Array.from({length:7},(_,i)=>({gift_id:i+1,gift_date:`2026-12-${25-i}`,details:{kind:'letter'},note:`fake-${i+1}`,title:'',label:'',theme:'',image:'',audio:''}));
  gifts[5]={...gifts[5],details:{kind:'bear'},audio};gifts[4]={...gifts[4],details:{kind:'photo',originalImage:original},image:photo};
  const media=[{id:photo,kind:'photo',mime_type:'image/png',bytes:png},{id:original,kind:'photo',mime_type:'image/png',bytes:png},{id:audio,kind:'audio',mime_type:'audio/wav',bytes:wav}].map(m=>({...m,calendar_id:calendar.id}));
  const input={calendar,gifts,media,progress:[{gift_id:7,opened_at:'2026-12-19T12:00:00Z',hanging_at:'2026-12-19T13:00:00Z'}],consents:[{calendar_id:calendar.id,receiver_id:calendar.receiver_id,consent:1}],code:'abcdefghijk2',timezone:'Asia/Taipei',publishedAt:'2026-12-02T00:00:00Z'};
  return {input,token,secret,photo,original,audio,png,wav};
}

test('local conversion retries staged media once and preserves dates, consent, binding and share',async t=>{
  const app=await createLocalLegacyImport();t.after(()=>app.close());
  const {input,token,secret,photo,original,audio,png,wav}=await fixture();
  await assert.rejects(app.run({...input,interruptAfterStage:true}),/simulated interruption/);
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,0);
  assert.equal(app.objects.size,3);
  const changedEarly={...input,gifts:input.gifts.map((g,i)=>i===0?{...g,note:'changed before commit'}:g)};
  await assert.rejects(app.run(changedEarly),/import conflict/);
  const changedCrop={...input,gifts:input.gifts.map((g,i)=>i===4?{...g,details:{...g.details,crop:{zoom:2,x:0,y:0}}}:g)};
  await assert.rejects(app.run(changedCrop),/import conflict/);
  const alteredAudio=Buffer.from(wav);alteredAudio[100]^=1;
  await assert.rejects(app.run({...input,media:input.media.map(m=>m.id===audio?{...m,bytes:alteredAudio}:m)}),/import conflict/);
  assert.deepEqual(app.objects.get(`digixmas/${input.code}/${audio}`),wav);
  assert.equal(await app.run(input),'imported');assert.equal(await app.run(input),'already-imported');
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,1);
  const saved=(await app.db.query('SELECT day,text,media_url FROM digixmas.gift_content ORDER BY day')).rows;
  assert.equal(saved[0].text,'fake-7');assert.equal(saved[1].media_url,`media:${audio}`);assert.equal(saved[2].media_url,`media:${photo}`);
  const dates=(await app.db.query('SELECT opened_at,hung_at FROM digixmas.opens JOIN digixmas.gift_days USING (gift_code,day) WHERE day=1')).rows[0];
  assert.equal(new Date(dates.opened_at).toISOString(),'2026-12-19T12:00:00.000Z');assert.equal(new Date(dates.hung_at).toISOString(),'2026-12-19T13:00:00.000Z');
  assert.equal((await app.db.query('SELECT email_consent FROM digixmas.recipient_settings')).rows[0].email_consent,false);
  assert.equal((await app.db.query('SELECT consent FROM local_rehearsal.consents')).rows[0].consent,true);
  assert.deepEqual(app.objects.get(`private-archive/${input.calendar.id}/${original}`),png);
  assert.deepEqual(app.objects.get(`digixmas/${input.code}/${audio}`),wav);
  const client={query:async(text,values=[]) => (await app.db.query(text,values)).rows};
  assert.equal((await resolveInvite(client,token,input.calendar.receiver_id,input.timezone,secret)).calendarId,input.code);
  assert.equal((await resolveInvite(client,token,'other@example.test',input.timezone,secret)).status,409);
  assert.equal(await authorizedMediaPath(client,input.code,3,input.calendar.receiver_id,new Date('2026-12-20T04:00:00Z')),null);
  assert.equal(await authorizedMediaPath(client,input.code,2,'other@example.test',new Date('2026-12-20T04:00:00Z')),null);
  assert.ok(await authorizedMediaPath(client,input.code,2,input.calendar.receiver_id,new Date('2026-12-20T04:00:00Z')));
  const changed={...input,gifts:input.gifts.map((g,i)=>i===0?{...g,note:'changed'}:g)};
  await assert.rejects(app.run(changed),/import conflict/);
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,1);
});

test('local conversion refuses invalid photo and audio before changing database or fake storage',async t=>{
  const app=await createLocalLegacyImport();t.after(()=>app.close());
  const {input,photo,audio}=await fixture();
  const bad={...input,media:input.media.map(m=>m.id===photo?{...m,bytes:Buffer.from('not an image')}:m)};
  await assert.rejects(app.run(bad),/invalid media content/);
  const badAudio={...input,media:input.media.map(m=>m.id===audio?{...m,bytes:Buffer.from('not audio')}:m)};
  await assert.rejects(app.run(badAudio),/invalid media content/);
  await assert.rejects(app.run({...input,calendar:{...input.calendar,bound_at:null}}),/incomplete binding/);
  assert.equal(app.objects.size,0);
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,0);
});

test('failed local database transaction rolls back and retries the same attempt',async t=>{
  const app=await createLocalLegacyImport();t.after(()=>app.close());
  const {input}=await fixture();
  await assert.rejects(app.run({...input,interruptInTransaction:true}),/simulated transaction failure/);
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,0);
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM local_rehearsal.imports')).rows[0].n,0);
  assert.equal(await app.run(input),'imported');
});

test('a fresh process can resume a staged local conversion without duplicates',async t=>{
  const initial=await createLocalLegacyImport(),directory=initial.directory;
  await initial.close();
  const {input}=await fixture();
  const serialized=JSON.stringify({directory,input:{...input,media:input.media.map(m=>({...m,bytes:m.bytes.toString('base64')}))}});
  const source=`import {readFileSync} from 'node:fs';
import {createLocalLegacyImport} from './tests/support/legacy-import-local.mjs';
const {directory,input}=JSON.parse(readFileSync(0,'utf8'));
input.media=input.media.map(m=>({...m,bytes:Buffer.from(m.bytes,'base64')}));
const app=await createLocalLegacyImport(directory);
if(process.argv[1]==='interrupt') {try {await app.run({...input,interruptAfterStage:true});} catch {process.exit(9);}}
const result=await app.run(input);await app.close();process.stdout.write(result);`;
  const launch=(mode,data=serialized)=>spawnSync(process.execPath,['--experimental-strip-types','--import','./db/ts-resolve.mjs','--input-type=module','-e',source,mode],{cwd:process.cwd(),input:data,encoding:'utf8',env:{PATH:process.env.PATH,TMPDIR:process.env.TMPDIR}});
  const interrupted=launch('interrupt');assert.equal(interrupted.status,9,interrupted.stderr);
  const changed=JSON.parse(serialized);changed.input.gifts[0].note='changed after restart';
  const rejected=launch('resume',JSON.stringify(changed));assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/import conflict/);
  const resumed=launch('resume');assert.equal(resumed.status,0,resumed.stderr);assert.equal(resumed.stdout,'imported');
  const repeated=launch('resume');assert.equal(repeated.status,0,repeated.stderr);assert.equal(repeated.stdout,'already-imported');
  const check=await createLocalLegacyImport(directory);t.after(()=>check.close());
  assert.equal((await check.db.query('SELECT count(*)::int AS n FROM digixmas.gifts')).rows[0].n,1);
  assert.equal(check.objects.size,3);
});

test('reads a synthetic old SQLite snapshot without changing it and imports it by date',async t=>{
  const app=await createLocalLegacyImport();t.after(()=>app.close());
  const {input}=await fixture(),path=join(app.directory,'fake-source.sqlite'),source=new DatabaseSync(path);
  source.exec(`CREATE TABLE calendars(id text,sender_id text,receiver_id text,bound_at text,recipient_name text,share_token_hash text,status text,receiver_binding_active integer,created_at text,updated_at text);
    CREATE TABLE gifts(calendar_id text,gift_id integer,gift_date text,details text,note text,title text,label text,theme text,image text,audio text);
    CREATE TABLE progress(calendar_id text,gift_id integer,opened_at text,hanging_at text);
    CREATE TABLE media(id text,calendar_id text,kind text,mime_type text,bytes blob);
    CREATE TABLE reminder_consents(calendar_id text,receiver_id text,consent integer);`);
  const c=input.calendar;
  source.prepare('INSERT INTO calendars VALUES (?,?,?,?,?,?,?,?,?,?)').run(c.id,c.sender_id,c.receiver_id,c.bound_at,c.recipient_name,c.share_token_hash,c.status,1,c.created_at,c.updated_at);
  const insertGift=source.prepare('INSERT INTO gifts VALUES (?,?,?,?,?,?,?,?,?,?)');
  for(const g of input.gifts)insertGift.run(c.id,g.gift_id,g.gift_date,JSON.stringify(g.details),g.note,g.title,g.label,g.theme,g.image,g.audio);
  for(const p of input.progress)source.prepare('INSERT INTO progress VALUES (?,?,?,?)').run(c.id,p.gift_id,p.opened_at,p.hanging_at);
  for(const m of input.media)source.prepare('INSERT INTO media VALUES (?,?,?,?,?)').run(m.id,m.calendar_id,m.kind,m.mime_type,m.bytes);
  for(const x of input.consents)source.prepare('INSERT INTO reminder_consents VALUES (?,?,?)').run(x.calendar_id,x.receiver_id,x.consent);
  source.close();
  const digest=()=>createHash('sha256').update(readFileSync(path)).digest('hex'),before=digest();
  const snapshot=readLocalLegacyFixture(app.directory,c.id);
  assert.equal(await app.run({...snapshot,code:input.code,timezone:input.timezone,publishedAt:input.publishedAt}),'imported');
  assert.equal(digest(),before);
  assert.equal((await app.db.query('SELECT text FROM digixmas.gift_content WHERE day=1')).rows[0].text,'fake-7');
  assert.equal((await app.db.query('SELECT count(*)::int AS n FROM local_rehearsal.consents')).rows[0].n,1);
});
