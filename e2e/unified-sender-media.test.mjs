// Run only against the isolated local-preview service; it provides fake identities and fake media.
import assert from 'node:assert/strict';
import { newAttempt, submitAttempt, closeAttempt } from '../src/app/studio/unified-submission.ts';

const base = 'http://127.0.0.1:4393';
const originalFetch = globalThis.fetch;
const login = await originalFetch(`${base}/api/test/login`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({user:'alice'}) });
assert.equal(login.status, 200, 'requires isolated fake-login service');
const cookie = login.headers.get('set-cookie').split(';')[0];
let dropSuccess = true, dropUpload = true, finalPosts = 0, uploadPosts = 0;
const submitted = [];
globalThis.fetch = async (url, options = {}) => {
  if (typeof url !== 'string' || !url.startsWith('/api/')) return originalFetch(url, options);
  const response = await originalFetch(base + url, { ...options, headers:{...options.headers,cookie} });
  if (url === '/api/gift/finalize') { submitted.push(options.body); finalPosts++; if (dropSuccess && response.status === 201) { dropSuccess = false; throw new Error('simulated lost response'); } }
  return response;
};
const fakeUpload = async (_path, blob, options) => {
  const {code,id,kind,sha256} = JSON.parse(options.clientPayload);
  const form = new FormData(); form.set('code',code);form.set('id',id);form.set('kind',kind);form.set('sha256',sha256);form.set('file',blob,kind);
  const response = await originalFetch(base+'/api/gift/media/upload',{method:'POST',headers:{cookie},body:form});
  assert.equal(response.status,200,await response.text());
  uploadPosts++;if(dropUpload){dropUpload=false;throw new Error('simulated lost upload response');}
  return {url:'',pathname:'',contentType:blob.type,contentDisposition:''};
};
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII=';
const wav = Buffer.alloc(8044);wav.write('RIFF',0);wav.writeUInt32LE(8036,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(8000,28);wav.writeUInt16LE(1,32);wav.writeUInt16LE(8,34);wav.write('data',36);wav.writeUInt32LE(8000,40);
const gifts=[{type:'photo',text:'',signature:'',frame:3,photo:`data:image/png;base64,${png}`},{type:'bear',text:'',signature:'',audio:`data:audio/wav;base64,${wav.toString('base64')}`},...Array.from({length:5},()=>({type:'letter',text:'假信件',signature:'',paper:2}))];
const attempt=newAttempt(gifts,'假收件者');
await assert.rejects(submitAttempt(attempt,fakeUpload),/simulated lost upload response/);
const firstMediaId=attempt.media.get(0).id;
await assert.rejects(submitAttempt(attempt,fakeUpload),/simulated lost response/);
assert.equal(attempt.media.get(0).id,firstMediaId);
assert.equal(uploadPosts,2,'successful upload should be recovered by the same ID');
assert.equal(attempt.media.size,2);
const url=await submitAttempt(attempt,fakeUpload);
assert.equal(new URL(url).pathname,`/gift/${attempt.code}`);
assert.equal(finalPosts,2,'retry must use the same frozen payload');
assert.equal(submitted[0],submitted[1],'retry payload must be identical');
assert.equal(JSON.parse(submitted[0]).gifts[0].content.frame,3);
assert.equal(JSON.parse(submitted[0]).gifts[2].content.paper,2);
const dashboard=await (await globalThis.fetch('/api/dashboard?timezone=Asia%2FTaipei')).json();
assert.equal(dashboard.sent.filter(item=>item.id===attempt.code).length,1);
const already=await closeAttempt(attempt);assert.equal(already,'succeeded');
const abandoned=newAttempt(Array.from({length:7},()=>({type:'snow',text:'',signature:''})),'取消送出');
const reg=await globalThis.fetch('/api/gift/submissions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idempotencyKey:abandoned.code})});assert.equal(reg.status,200);
assert.equal(await closeAttempt(abandoned),'failed');
await assert.rejects(submitAttempt(abandoned,fakeUpload),/已關閉/);
console.log('PASS fake photo/audio, lost upload and finalize responses, retry and single calendar');
