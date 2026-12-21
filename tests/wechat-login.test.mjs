import test from "node:test";
import assert from "node:assert/strict";

// Run the real Auth.js credentials flow. Only replace Next's request context
// and WeChat's outbound token exchange. No ports, network or database.
test("WeChat OAuth returns to the original page, creates a session and rejects replay", async t => {
  const jar = new Map();
  const origin = "https://example.invalid";
  const env = {
    AUTH_URL: origin, AUTH_TRUST_HOST: "true", AUTH_SECRET: "synthetic-credentials-test-only-123456",
    APP_ORIGIN: origin, WECHAT_LOGIN_ENABLED: "true", WECHAT_APP_ID: "wx_example",
    WECHAT_APP_SECRET: "dummy", DATABASE_URL: "", VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "feat/wechat-cny-checkout",
  };
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const headers = async () => new Headers({
    host: "example.invalid", "x-forwarded-proto": "https",
    cookie: [...jar].map(([key,{ value }]) => key+"="+value).join("; "),
  });
  const cookies = async () => ({
    get: key => jar.get(key),
    set: (key,value) => jar.set(key,{ value }),
  });
  t.mock.module("next/headers", { namedExports: { headers, cookies } });
  const realNext = await import("next/server");
  t.mock.module("next/server", { namedExports: { ...realNext, connection: async () => {} } });
  const exchange = t.mock.method(globalThis, "fetch", async input => {
    assert.equal(new URL(input).origin, "https://api.weixin.qq.com");
    assert.equal(new URL(input).searchParams.get("code"), "test");
    return Response.json({ openid: "exampleOpenId", access_token: "test" });
  });
  const { POST, GET: availability } = await import("@/app/api/wechat/login/route");
  const { GET } = await import("@/app/api/wechat/callback/route");
  const { auth } = await import("@/auth");
  const start = site => POST(new Request(origin+"/api/wechat/login", {
    method: "POST", headers: { origin: site }, body: JSON.stringify({ returnTo: "/studio?create=1" }),
  }));
  const entry = (ua, site = origin) => availability(new Request(site+"/api/wechat/login", {
    headers: { "user-agent": ua },
  })).json();
  const wx = "MicroMessenger/8.0";
  assert.deepEqual(await entry(wx), { available: true, preview: false });
  assert.deepEqual(await entry(wx, "https://other.invalid"), { available: false, preview: true });
  process.env.WECHAT_LOGIN_ENABLED = "false";
  assert.deepEqual(await entry("Chrome"), { available: false, preview: true });
  assert.deepEqual(await entry(wx), { available: false, preview: true });
  assert.equal((await start(origin)).status, 404);
  assert.equal(jar.size, 0);
  process.env.VERCEL_ENV = "production";
  assert.deepEqual(await entry("Chrome"), { available: false, preview: false });
  process.env.VERCEL_ENV = "preview";
  process.env.VERCEL_GIT_COMMIT_REF = "main";
  assert.deepEqual(await entry(wx), { available: false, preview: false });
  process.env.WECHAT_LOGIN_ENABLED = "true";
  assert.equal((await start("https://other.invalid")).status, 403);
  const response = await start(origin);
  assert.equal(response.status, 200);
  const url = new URL((await response.json()).url);
  const state = url.searchParams.get("state");
  const callback = state => GET(new Request(origin+"/api/wechat/callback?code=test&state="+state));
  assert.equal((await callback("different")).status, 400);
  assert.equal(exchange.mock.callCount(), 0);
  const success = await callback(state);
  assert.equal(success.status, 303);
  assert.equal(success.headers.get("location"), origin+"/studio?create=1");
  assert.ok(jar.has("__Secure-authjs.session-token"));
  const session = await auth();
  assert.match(session.user.email, /^wx-.*@wechat\.invalid$/);
  assert.equal((await callback(state)).status, 400);
  assert.equal(exchange.mock.callCount(), 1);
});
