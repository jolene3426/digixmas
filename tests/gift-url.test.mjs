import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mailBody, sendMail } from '../src/lib/send-mail.ts';

test('legacy email uses APP_ORIGIN without a fallback website', () => {
  const before=process.env.APP_ORIGIN;
  try {
    process.env.APP_ORIGIN='https://example.test';
    const mail={kind:'day_open',audience:'recipient',to:'fake@example.test'};
    assert.match(mailBody('abcdefghijk2',mail),/https:\/\/example\.test\/gift\/abcdefghijk2\?from=email/);
    delete process.env.APP_ORIGIN;
    assert.doesNotMatch(mailBody('abcdefghijk2',mail),/https?:\/\//);
  } finally { if(before === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN=before; }
});

test('missing sender address never calls the mail provider', async () => {
  const saved={key:process.env.RESEND_API_KEY,from:process.env.RESEND_FROM,db:process.env.DATABASE_URL,fetch:globalThis.fetch};
  const requests=[];
  try {
    process.env.RESEND_API_KEY='fake-key';
    delete process.env.RESEND_FROM;
    process.env.DATABASE_URL='postgresql://fake:fake@localhost/fake';
    globalThis.fetch=async input => { requests.push(String(input)); throw new Error('simulated logging unavailable'); };
    await assert.rejects(sendMail('abcdefghijk2',{kind:'day_open',audience:'recipient',to:'fake@example.test'}));
    assert.ok(requests.every(url=>!url.includes('api.resend.com')));
  } finally {
    for(const [key,value] of [['RESEND_API_KEY',saved.key],['RESEND_FROM',saved.from],['DATABASE_URL',saved.db]]) {
      if(value === undefined) delete process.env[key]; else process.env[key]=value;
    }
    globalThis.fetch=saved.fetch;
  }
});

test('source has no hard-coded incorrect domains', () => {
  const walk = dir => readdirSync(dir,{withFileTypes:true}).flatMap(entry => entry.isDirectory() ? walk(join(dir,entry.name)) : [join(dir,entry.name)]);
  const files=walk(new URL('../src',import.meta.url).pathname);
  for(const file of files) assert.doesNotMatch(readFileSync(file,'utf8'),/vercel\.app|digixmas\.com/i,file);
});
