import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, generateKeyPairSync, sign, verify } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { authorizeUrl, exchange, loginConfig, returnPath, wechatAccount } from "../src/lib/wechat-login.ts";
import { accountLabel } from "../src/lib/wechat-account.ts";
import { checkoutConfig, notification, verificationConfig } from "../src/lib/wechat-pay.ts";
import { startOrder, reconcile, settle } from "../src/lib/wechat-store.ts";
import { readQuota } from "../src/lib/promo-store.ts";
import { registerSubmission, finalizeWithQuota } from "../src/lib/submission-store.ts";
import { resolveLoginWithStore, createBindingStore } from "../src/lib/access.ts";
import { dispatchReminder } from "../src/lib/reminder-dispatch.ts";

const platform = generateKeyPairSync("rsa", { modulusLength: 2048 });
const merchant = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = {
  WECHAT_APP_ID: "wx_test", WECHAT_APP_SECRET: "test-only", APP_ORIGIN: "https://example.invalid",
  WECHAT_LOGIN_ENABLED: "true", WECHAT_PAY_ENABLED: "true", BILLING_ENABLED: "true",
  WECHAT_API_V3_KEY: "a".repeat(32), WECHAT_PUBLIC_KEY_ID: "PUB_KEY_ID_1",
  WECHAT_PUBLIC_KEY: platform.publicKey.export({ format:"pem", type:"spki" }).toString(),
  WECHAT_MCH_ID: "1234", WECHAT_MCH_SERIAL: "1234",
  WECHAT_MCH_PRIVATE_KEY: merchant.privateKey.export({ format:"pem", type:"pkcs8" }).toString(),
};
const config = checkoutConfig(env), openid = "wxExampleUser", owner = wechatAccount(config.appId,openid);
const payment = { mchid: config.merchant, appid: config.appId, trade_state: "SUCCESS", trade_type: "JSAPI",
  transaction_id: "987654321", payer: { openid }, amount: { currency: "CNY", total: 990 } };

function signed(raw, time = Math.floor(Date.now()/1000)) {
  return new Headers({ "Wechatpay-Timestamp": String(time), "Wechatpay-Nonce": "salt", "Wechatpay-Serial": config.keyId,
    "Wechatpay-Signature": sign("RSA-SHA256",Buffer.from(time+"\nsalt\n"+raw+"\n"),platform.privateKey).toString("base64") });
}

function envelope(data, refund = false) {
  const nonce = "123456789012";
  const cipher = createCipheriv("aes-256-gcm",Buffer.from(config.key),Buffer.from(nonce));
  cipher.setAAD(Buffer.from("test"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final(),cipher.getAuthTag()]).toString("base64");
  return JSON.stringify({ event_type: refund ? "REFUND.SUCCESS" : "TRANSACTION.SUCCESS",
    resource: { algorithm:"AEAD_AES_256_GCM", nonce, associated_data:"test", ciphertext } });
}

test("Independent switches, state, local redirects and pseudonymous account", async t => {
  assert.equal(loginConfig({}),null);
  assert.equal(checkoutConfig({}),null);
  for (const flag of ["WECHAT_LOGIN_ENABLED","WECHAT_PAY_ENABLED","BILLING_ENABLED"]) {
    const off = { ...env, [flag]: "false" };
    assert.equal(checkoutConfig(off),null);
    assert.ok(verificationConfig(off));
  }
  assert.ok(loginConfig({...env,WECHAT_PAY_ENABLED:"false"}));
  assert.equal(returnPath("//other.invalid"),"/studio");
  assert.equal(returnPath("/gift/abc"),"/gift/abc");
  const login = loginConfig(env), {state,url} = authorizeUrl(login);
  assert.equal(new URL(url).searchParams.get("scope"),"snsapi_base");
  assert.equal(new URL(url).searchParams.get("redirect_uri"),env.APP_ORIGIN+"/api/wechat/callback");
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json({openid,access_token:"test"}));
  assert.equal(await exchange(login,"code",state,"wrong"),null);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(await exchange(login,"code",state,state+"|/studio"),{id:openid,email:owner});
  assert.notEqual(owner,wechatAccount("different",openid));
  assert.notEqual(owner,wechatAccount(config.appId,openid.toLowerCase()));
  assert.doesNotMatch(accountLabel(owner),/@|wxExampleUser/);
});

test("Verify signature, freshness, key ID and authenticated payload before parsing events", () => {
  const raw = envelope(payment);
  assert.deepEqual(notification(config,signed(raw),raw),{data:payment,refund:false});
  assert.throws(()=>notification(config,signed(raw),raw+" "));
  assert.throws(()=>notification(config,signed(raw,1),raw));
  assert.throws(()=>notification({...config,keyId:"other"},signed(raw),raw));
  assert.throws(()=>notification({...config,key:"b".repeat(32)},signed(raw),raw));
});

test("JSAPI order reuse, verified query, binding, refunds, replays, no email and free quota", async t => {
  const db = new PGlite();
  t.after(()=>db.close());
  for (const file of readdirSync("db/migrations").filter(f=>f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync("db/migrations/"+file,"utf8"));
  }
  const client = {
    query: async (sql,args=[]) => (await db.query(sql,args)).rows,
    transaction: build => db.transaction(async tx => {
      const queries = build({query:(sql,args=[])=>()=>tx.query(sql,args)});
      const rows = [];
      for(const query of queries) rows.push((await query()).rows);
      return rows;
    }),
  };
  const query=client.query;
  await query("INSERT INTO digixmas.account_profiles(email,name) VALUES($1,'Sam')",[owner]);
  const send = async (code,paid) => {
    const quota = {exempt:paid,paid,baseLimit:1,nonPaidLimit:1};
    assert.equal(await registerSubmission(client,owner,code,quota),true);
    const body={idempotencyKey:code,timezone:"Asia/Taipei",recipientName:"Recipient",
      gifts:Array.from({length:7},(_,i)=>({id:i+1,date:"2026-12-"+(19+i),content:{kind:"snow"}}))};
    assert.equal((await finalizeWithQuota(client,owner,body,"test",async()=>quota)).status,201);
  };
  const free="abcdefghijk2", paid="abcdefghijk3";
  await send(free,false);
  assert.equal((await readQuota(client,owner)).remaining,0);
  assert.equal((await query("SELECT sender_reminders_enabled FROM digixmas.gifts"))[0].sender_reminders_enabled,false);
  await query("INSERT INTO digixmas.reminder_outbox(gift_code,kind,day,status) VALUES($1,'sender_unbound',0,'queued')",[free]);
  let emailed=false;
  await dispatchReminder(client,free,"sender_unbound",0,new Date("2026-12-19T10:00:00Z"),async()=>{emailed=true;});
  assert.equal(emailed,false);
  const store=createBindingStore(query);
  assert.equal((await resolveLoginWithStore(free,owner,null,store)).action,"preview");
  const other=wechatAccount(config.appId,"otherUser");
  assert.equal((await resolveLoginWithStore(free,other,null,store)).action,"bound");
  assert.equal((await resolveLoginWithStore(free,"google@example.invalid",null,store)).action,"blocked");
  let order;
  const mock=t.mock.method(globalThis,"fetch",async (url,opts)=>{
    assert.ok(url.startsWith("https://api.mch.weixin.qq.com/v3/pay/transactions/"));
    if (opts.method==="POST") {
      const body=JSON.parse(opts.body);
      assert.deepEqual(body.amount,payment.amount);
      assert.deepEqual(body.payer,payment.payer);
      order={...payment,out_trade_no:body.out_trade_no};
    }
    const raw=JSON.stringify(opts.method==="POST"?{prepay_id:"synthetic"}:order);
    return new Response(raw,{headers:signed(raw)});
  });
  const params=await startOrder(client,config,openid);
  assert.ok(verify("RSA-SHA256",Buffer.from([params.appId,params.timeStamp,params.nonceStr,params.package,""].join("\n")),
    merchant.publicKey,Buffer.from(params.paySign,"base64")));
  await startOrder(client,config,openid);
  assert.equal(mock.mock.callCount(),1);
  for(const wrong of [{amount:{currency:"CNY",total:1}},{amount:{currency:"USD",total:990}},
    {appid:"other"},{mchid:"other"},{payer:{openid:"otherUser"}},{trade_state:"NOTPAY"},{out_trade_no:"0".repeat(32)}]) {
    await assert.rejects(settle(client,config,{...order,...wrong},false));
  }
  assert.equal((await readQuota(client,owner)).remaining,0);
  await reconcile(client,config,owner);
  await settle(client,config,order,false);
  assert.equal((await readQuota(client,owner)).remaining,null);
  await send(paid,true);
  const refund=async (refund_id,amount)=>{
    const raw=envelope({mchid:config.merchant,transaction_id:order.transaction_id,out_trade_no:order.out_trade_no,
      refund_id,refund_status:"SUCCESS",amount:{total:990,refund:amount}},true);
    const event=notification(config,signed(raw),raw);
    await settle(client,config,event.data,event.refund);
  };
  await refund("1",500);
  await refund("1",500);
  assert.equal((await readQuota(client,owner)).remaining,null);
  await refund("2",490);
  await settle(client,config,order,false);
  assert.equal((await readQuota(client,owner)).remaining,0);
  assert.deepEqual(await query("SELECT gift_code,enabled FROM digixmas.calendar_unlocks"),[{gift_code:paid,enabled:false}]);
  await startOrder(client,config,openid);
  order.transaction_id="222";
  await refund("3",990);
  await settle(client,config,order,false);
  assert.equal((await readQuota(client,owner)).remaining,0);
  await startOrder(client,config,openid);
  order.transaction_id="333";
  await settle(client,config,order,false);
  assert.equal((await query("SELECT enabled FROM digixmas.calendar_unlocks"))[0].enabled,true);
});

test("Real checkout route rejects stale accounts and ignores client success claims", async t => {
  const {stubServer,loadRoute}=await import("./fixtures/route-stubs.mjs");
  const {encode}=await import("next-auth/jwt");
  const secret="isolated-wechat-route-fixture";
  const cookie="__Secure-authjs.session-token";
  const jwt=await encode({secret,salt:cookie,token:{email:owner,wechatOpenId:openid}});
  const db={query:async sql=>{
    if(sql.includes("wechat_checkouts")) return [];
    if(sql.includes("to_regclass")) return [{present:true}];
    if(sql.includes("account_quotas")) return [{bonus:0,used:1}];
    if(sql.includes("polar_orders")) return [];
    throw Error("Unexpected query");
  }};
  stubServer(t,{email:owner,client:db,env:{...env,AUTH_SECRET:secret}});
  const checkout=await loadRoute("payment/wechat");
  const check=(account,origin=config.origin)=>checkout.POST(new Request(config.origin+"/api/payment/wechat",{
    method:"POST",headers:{cookie:cookie+"="+jwt,origin},body:JSON.stringify({
      action:"check",timezone:"Asia/Shanghai",account,paid:true,amount:1,
    }),
  }));
  assert.equal((await check(owner,"https://other.invalid")).status,403);
  assert.equal((await check("other")).status,409);
  assert.deepEqual(await (await check(owner)).json(),{available:false});
  const webhook=await loadRoute("webhook/wechat");
  assert.equal((await webhook.POST(new Request(config.origin,{method:"POST",body:'{"paid":true}'}))).status,400);
  process.env.WECHAT_PAY_ENABLED="false";
  assert.equal((await check(owner)).status,404);
  const raw=envelope(payment);
  assert.equal((await webhook.POST(new Request(config.origin,{method:"POST",body:raw,headers:signed(raw)}))).status,500);
});

test("WeChat bridge cannot grant access even on a local success response", async t=>{
  const {wechatCheckout}=await import("../src/app/studio/wechat-checkout.ts");
  const before=globalThis.window;
  t.after(()=>{ if(before===undefined) delete globalThis.window; else globalThis.window=before; });
  let status="ok";
  globalThis.window={setTimeout,clearTimeout,WeixinJSBridge:{invoke(method,params,done){
    assert.equal(method,"getBrandWCPayRequest");
    done({err_msg:"get_brand_wcpay_request:"+status});
  }}};
  t.mock.method(globalThis,"fetch",async()=>Response.json({params:{}}));
  assert.equal(await wechatCheckout(owner,"start"),"check");
  status="cancel";
  assert.equal(await wechatCheckout(owner,"start"),"cancel");
  status="fail";
  await assert.rejects(wechatCheckout(owner,"start"));
});
