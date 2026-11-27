import assert from 'node:assert/strict';
import {randomInt} from 'node:crypto';
const port=Number(process.argv[2]??4391);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('invalid local port');
const base=`http://127.0.0.1:${port}`;
async function login(user){const r=await fetch(base+'/api/test/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
async function call(cookie,path,body){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json();if(r.status>=500)throw Error(`${path} ${r.status} ${JSON.stringify(v)}`);return {status:r.status,body:v};}
const alice=await login('alice'),bob=await login('bob'),mallory=await login('mallory');
assert.equal((await call(alice,'/api/profile',{name:'Alice'})).body.name,'Alice');
const chars='abcdefghijkmnpqrstuvwxyz23456789',key=Array.from({length:12},()=>chars[randomInt(chars.length)]).join('');
assert.equal((await call(alice,'/api/gift/submissions',{idempotencyKey:key})).status,200);
const gifts=Array.from({length:7},(_,i)=>({id:i+1,date:`2026-12-${19+i}`,content:{kind:'letter',note:`synthetic-${i+1}`}}));
const payload={idempotencyKey:key,timezone:'Asia/Taipei',recipientName:'Bob',gifts};
assert.equal((await call(alice,'/api/gift/finalize',payload)).status,201);assert.equal((await call(alice,'/api/gift/finalize',payload)).status,201);
assert.equal((await call(bob,'/api/invites',{linkToken:key,timezone:'Asia/Taipei'})).body.calendarId,key);
assert.equal((await call(alice,'/api/gift/recipient',{giftCode:key,timezone:'Asia/Taipei'})).body.action,'preview');
const received=await call(bob,'/api/gift/recipient',{giftCode:key,timezone:'Asia/Taipei'});
assert.equal(received.body.action,'bound');assert.equal(received.body.days[0].text,'synthetic-1');assert.equal(received.body.days[2].text,null);
assert.equal((await call(mallory,'/api/gift/recipient',{giftCode:key,timezone:'Asia/Taipei'})).status,403);
assert.equal((await call(mallory,'/api/invites',{linkToken:key,timezone:'Asia/Taipei'})).status,409);
assert.equal((await call(bob,'/api/gift/open',{giftCode:key,day:3,timezone:'Asia/Taipei'})).status,403);
assert.equal((await call(bob,'/api/gift/open',{giftCode:key,day:2,timezone:'Asia/Taipei'})).status,200);
assert.equal((await call(bob,'/api/gift/open',{giftCode:key,day:2,timezone:'Asia/Taipei',action:'hang'})).status,200);
const after=await call(bob,'/api/gift/recipient',{giftCode:key,timezone:'Asia/Taipei'});
assert.equal(new Date(after.body.days[1].openedAt).toISOString(),'2026-12-20T04:00:00.000Z');
assert.equal(new Date(after.body.days[1].hangingAt).toISOString(),'2026-12-20T04:00:00.000Z');
assert.ok((await call(bob,'/api/dashboard?timezone=Asia%2FTaipei')).body.received.some(entry=>entry.id===key));
console.log('PASS local HTTP: fake accounts, idempotent finalize, preview, permanent binding, locked future content, open, hang, dashboard');
