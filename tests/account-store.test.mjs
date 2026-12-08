import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {saveProfile,getProfile,dashboard} from '../src/lib/account-store.ts';

test('profiles and sent/received dashboards are scoped to the authenticated account',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  for(const f of ['001_init.sql','002_progress_view.sql','003_fix_gift_code_check.sql','004_allow_multiple_received_calendars.sql','014_account_profiles.sql','021_promo_codes.sql','022_promo_redemptions.sql','023_account_quotas.sql','024_polar_payments.sql']) await db.exec(readFileSync(new URL(`../db/migrations/${f}`,import.meta.url),'utf8'));
  const client={query:async(text,values=[]) => (await db.query(text,values)).rows};
  const alice='alice@example.test',bob='bob@example.test',other='other@example.test';
  assert.equal(await getProfile(client,alice),null);
  assert.equal(await saveProfile(client,alice,'Alice'), 'Alice');
  assert.equal(await saveProfile(client,alice,'Changed'), 'Changed');
  assert.equal(await getProfile(client,alice), 'Changed');
  assert.equal(await getProfile(client,bob),null);
  for(const [code,sender,receiver,done] of [['abcdefghijk2',alice,bob,true],['abcdefghijk3',other,bob,true],['abcdefghijk4',alice,null,false]]) {
    await db.query(`INSERT INTO digixmas.gifts (gift_code,sender_email,recipient_email,recipient_name,completed_at) VALUES ($1,$2,$3,'Friend',${done?'now()':'NULL'})`,[code,sender,receiver]);
    await db.query('INSERT INTO digixmas.opens (gift_code,day,opened_date) VALUES ($1,1,$2)',[code,code==='abcdefghijk3'?'2026-12-19':null]);
  }
  const now=new Date('2026-12-19T03:00:00Z');
  const a=await dashboard(client,alice,'Asia/Taipei',now);
  assert.deepEqual(a.sent.map(x=>x.id),['abcdefghijk2']);assert.equal(a.sent[0].shareKey,'abcdefghijk2');assert.deepEqual(a.received,[]);
  const b=await dashboard(client,bob,'Asia/Taipei',now);
  assert.equal(b.sent.length,0);assert.equal(b.received.length,2);
  assert.equal(b.received.find(x=>x.id==='abcdefghijk2').todayUnopened,true);
  assert.equal(b.received.find(x=>x.id==='abcdefghijk3').todayUnopened,false);
  assert.equal((await dashboard(client,bob,'America/Los_Angeles',now)).received.every(x=>!x.todayUnopened),true);
  assert.equal(b.received.find(x=>x.id==='abcdefghijk2').senderName,'Changed');
  assert.equal(b.received.find(x=>x.id==='abcdefghijk3').senderName,null);
  assert.doesNotMatch(JSON.stringify(b),/@example\.test|senderEmail|recipientEmail/i);
  // entitlement rides along with the dashboard: alice used her 1 free slot,
  // bob (only received) still has his.
  assert.deepEqual(
    {limit:a.entitlement.limit,used:a.entitlement.used,bonus:a.entitlement.bonus,remaining:a.entitlement.remaining},
    {limit:1,used:1,bonus:0,remaining:0});
  assert.deepEqual(
    {limit:b.entitlement.limit,used:b.entitlement.used,remaining:b.entitlement.remaining},
    {limit:1,used:0,remaining:1});
  await assert.rejects(()=>dashboard(client,bob,'Mars/Olympus',now),RangeError);
});

test('Who’s there pending name 會覆寫既有 profile，工作坊只用 profileName',()=>{
  const route=readFileSync(new URL('../src/app/api/profile/route.ts',import.meta.url),'utf8');
  const studio=readFileSync(new URL('../src/app/studio/studio.tsx',import.meta.url),'utf8');
  const receiver=readFileSync(new URL('../src/app/gift/[token]/receiver.tsx',import.meta.url),'utf8');
  const workshop=readFileSync(new URL('../src/app/studio/workshop-dashboard.tsx',import.meta.url),'utf8');

  assert.match(route,/saveProfile/);
  assert.doesNotMatch(route,/createProfile/);
  assert.match(studio,/if \(pending\?\.trim\(\)\)/);
  assert.doesNotMatch(studio,/if \(!data\.name && pending\)/);
  assert.match(studio,/data\.name = \(await saved\.json\(\)\)\.name/);
  assert.equal((receiver.match(/if \(pending\?\.trim\(\)\)/g)??[]).length,2);
  assert.doesNotMatch(receiver,/if \(!profile\.name\) \{\s*const pending/);
  assert.match(studio,/<WorkshopDashboard name=\{profileName\}/);
  assert.match(workshop,/name \? w\(`\$\{name\}的\\n聖誕工作坊`/);
  assert.match(workshop,/: w\("聖誕工作坊", "Christmas Workshop"\)/);
});
