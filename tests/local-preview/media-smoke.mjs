import assert from 'node:assert/strict';
import {createHash,randomInt,randomBytes} from 'node:crypto';
import sharp from 'sharp';
const port=Number(process.argv[2]??4391);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('invalid local port');
const base=`http://127.0.0.1:${port}`;
async function login(user){const r=await fetch(base+'/api/test/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
async function json(cookie,path,body){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();if(r.status>=500)throw new Error(`${path} ${r.status}`);return {status:r.status,body:value};}
const alice=await login('alice'),bob=await login('bob'),mallory=await login('mallory'),chars='abcdefghijkmnpqrstuvwxyz23456789';
const code=Array.from({length:12},()=>chars[randomInt(chars.length)]).join('');
assert.equal((await json(alice,'/api/gift/submissions',{idempotencyKey:code})).status,200);
const photo=await sharp({create:{width:2,height:2,channels:3,background:'#234567'}}).png().toBuffer();
const audio=Buffer.alloc(8044);audio.write('RIFF',0);audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(8000,24);audio.writeUInt32LE(8000,28);audio.writeUInt16LE(1,32);audio.writeUInt16LE(8,34);audio.write('data',36);audio.writeUInt32LE(8000,40);
async function upload(kind,mime,bytes){const id=randomBytes(18).toString('base64url'),form=new FormData();form.set('code',code);form.set('id',id);form.set('kind',kind);form.set('sha256',createHash('sha256').update(bytes).digest('hex'));form.set('file',new Blob([bytes],{type:mime}),'fake');const r=await fetch(base+'/api/gift/media/upload',{method:'POST',headers:{cookie:alice},body:form});assert.equal(r.status,200);assert.equal((await r.json()).status,'ready');return id;}
const photoId=await upload('photo','image/png',photo),audioId=await upload('audio','audio/wav',audio);
const gifts=Array.from({length:7},(_,i)=>({id:i+1,date:`2026-12-${19+i}`,content:i===0?{kind:'photo',image:photoId}:i===1?{kind:'bear',audio:audioId}:{kind:'snow'}}));
assert.equal((await json(alice,'/api/gift/finalize',{idempotencyKey:code,timezone:'Asia/Taipei',recipientName:'Bob',gifts})).status,201);
assert.equal((await json(bob,'/api/gift/recipient',{giftCode:code,timezone:'Asia/Taipei'})).body.action,'bound');
assert.equal((await json(mallory,`/api/gift/media/access?code=${code}&day=1`)).status,404);
assert.equal((await json(alice,`/api/gift/media/access?code=${code}&day=1`)).status,404);
assert.equal((await json(alice,`/api/gift/sent?code=${code}`)).body.days[0].type,null);
assert.equal((await json(bob,'/api/gift/open',{giftCode:code,day:1,timezone:'Asia/Taipei'})).status,200);
assert.equal((await json(alice,`/api/gift/sent?code=${code}`)).body.days[0].type,'photo');
assert.equal((await json(alice,`/api/gift/media/access?code=${code}&day=1`)).status,200);
assert.equal((await json(alice,`/api/gift/sent?code=${code}`)).body.days[1].type,null);
for(const [day,expected] of [[1,photo],[2,audio]]){const access=await json(bob,`/api/gift/media/access?code=${code}&day=${day}`);assert.equal(access.status,200);const content=await fetch(base+access.body.url,{headers:{cookie:bob}});assert.equal(content.status,200);assert.deepEqual(Buffer.from(await content.arrayBuffer()),expected);}
console.log('PASS local HTTP: synthetic photo and recording, private mock, owner binding and unauthorized denial');
