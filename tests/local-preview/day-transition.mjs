import assert from 'node:assert/strict';
import {randomInt} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';

const port=Number(process.argv[2]),clock=process.argv[3];
if(!Number.isInteger(port)||port<1024||port>65535||!clock)throw new Error('Usage: node day-transition.mjs <port> <local test-clock.txt>');
const base=`http://127.0.0.1:${port}`,original=readFileSync(clock,'utf8');
async function login(user){const r=await fetch(base+'/api/test/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
async function post(cookie,path,body){const r=await fetch(base+path,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};}
try {
  writeFileSync(clock,'2026-12-20T15:59:59.000Z');
  const alice=await login('alice'),bob=await login('bob');
  const chars='abcdefghijkmnpqrstuvwxyz23456789',code=Array.from({length:12},()=>chars[randomInt(chars.length)]).join('');
  assert.equal((await post(alice,'/api/gift/submissions',{idempotencyKey:code})).status,200);
  const gifts=Array.from({length:7},(_,i)=>({id:i+1,date:`2026-12-${19+i}`,content:{kind:'letter',note:`day-${i+1}`}}));
  assert.equal((await post(alice,'/api/gift/finalize',{idempotencyKey:code,timezone:'Asia/Taipei',recipientName:'Bob',gifts})).status,201);
  const args={giftCode:code,timezone:'Asia/Taipei'};
  assert.equal((await post(bob,'/api/gift/recipient',args)).body.days[2].text,null);
  assert.equal((await post(bob,'/api/gift/open',{...args,day:3})).status,403);
  writeFileSync(clock,'2026-12-20T16:00:00.000Z');
  assert.equal((await post(bob,'/api/gift/recipient',args)).body.days[2].text,'day-3');
  assert.equal((await post(bob,'/api/gift/open',{...args,day:3})).status,200);
  assert.equal((await post(bob,'/api/gift/recipient',args)).body.days[2].opened,true);
  console.log('PASS local HTTP: same gift remains locked before Taipei midnight, unlocks at midnight, and records opening');
} finally {writeFileSync(clock,original);}
