// Opt-in check for the homepage-only Vercel Web Analytics change.
//
// Run against an isolated Preview with fake data:
//   PREVIEW_URL=https://... PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/... \
//     node e2e/analytics-homepage.playwright.mjs
//
// Loads the REAL Vercel analytics bundle served by the Preview (the
// /<hash>/script.js the page asks for) and intercepts the POST the script
// tries to send, aborting it so nothing leaves the browser. Assertions are on
// the payload the script actually attempted.
//
// Scenarios:
//   A. direct clean home: one POST, o = "/", no query/hash, no r
//   B. receiver gift page directly: no script, no POST, window.va undefined
//   C. full navigation with a gift referrer: unchanged referrer, no POST
//   D. home -> receiver gift page -> back home (soft history navigation):
//      moving away sends nothing, returning sends one clean home pageview
//   E. pushState to "/?query" on home: the script's SPA tracker fires, the
//      beforeSend filter drops it, no POST
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const base = process.env.PREVIEW_URL;
if (!base) throw new Error("PREVIEW_URL required");
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const FAKE_TOKEN = "fake-gift-token-analytics-e2e-only";

// The Vercel script refuses to report when navigator.webdriver is true or
// the UA contains "Headless". Use a normal-looking UA and clear webdriver so
// the real bundle runs, then intercept its own endpoints.
const browser = await chromium.launch({ headless: true, executablePath });

const SCRIPT_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

async function open() {
  const context = await browser.newContext({ userAgent: SCRIPT_UA });
  await context.addInitScript(() => { Object.defineProperty(navigator, "webdriver", { get: () => false }); });
  const scriptRequests = [];
  const posts = [];
  const capture = async (route) => {
    const req = route.request();
    posts.push({ url: req.url(), body: req.postData() });
    await route.abort("blockedbyclient");
  };
  await context.route("**/*", async (route) => {
    const u = route.request().url();
    const path = new URL(u).pathname;
    if (route.request().method() === "POST" && /\/(view|event)\/?$/.test(path)) return capture(route);
    if (/\/(?:[0-9a-f]{16}|_vercel\/insights|v1)\/script\.js$/.test(path) || new URL(u).hostname === "va.vercel-scripts.com") scriptRequests.push(u);
    await route.continue();
  });
  const page = await context.newPage();
  return { context, page, scriptRequests, posts };
}

const results = {};

// A. direct clean home
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  console.log("A script:", scriptRequests.length, "posts:", posts.length);
  assert.equal(scriptRequests.length, 1, "home loads the real analytics script once");
  assert.equal(posts.length, 1, "exactly one analytics POST on direct home");
  const p = JSON.parse(posts[0].body);
  console.log("A payload:", JSON.stringify(p));
  assert.equal(p.o, "/");
  assert.equal(p.r ?? "", "", "referrer sent is empty (the script drops it when same-host); no gift URL leaks");
  assert.equal(JSON.stringify(p).includes("utm_source"), false);
  assert.equal(JSON.stringify(p).includes("frag"), false);
  results.A = { posts: posts.length, payload: p };
  await context.close();
}

// B. direct receiver gift page — nothing
{
  const { context, page, scriptRequests, posts } = await open();
  const resp = await page.goto(`${base}/gift/${FAKE_TOKEN}`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  console.log("B status", resp?.status(), "script:", scriptRequests.length, "posts:", posts.length);
  assert.equal(resp?.status(), 200, "preview gift page exists");
  assert.equal(scriptRequests.length, 0, "receiver page must not load analytics");
  assert.equal(posts.length, 0, "receiver page must not send analytics");
  assert.equal(await page.evaluate(() => typeof window.va), "undefined", "receiver page never initialises analytics");
  results.B = { status: resp?.status(), script: scriptRequests.length, posts: posts.length };
  await context.close();
}

// C. receiver gift page -> home via a full page load
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/gift/${FAKE_TOKEN}`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  const ref = new URL("/gift/" + FAKE_TOKEN, base).href;
  await page.goto(new URL("/", base).href, { referer: ref, waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(scriptRequests.length, 1);
  assert.equal(await page.evaluate(() => document.referrer), ref);
  assert.equal(posts.length, 0, "referrer-bearing landing must be dropped");
  results.C = { posts: posts.length };
  await context.close();
}

// D. home -> receiver gift page -> back home (soft history navigation)
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(posts.length, 1, "initial home pageview");
  await page.evaluate((tok) => {
    window.history.pushState({}, "", "/gift/" + tok);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, FAKE_TOKEN);
  await page.waitForTimeout(1000);
  const afterGift = posts.length;
  await page.evaluate(() => {
    window.history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1500);
  console.log("D posts after gift:", afterGift, "after back:", posts.length, "scripts:", scriptRequests.length);
  assert.equal(scriptRequests.length, 1, "no analytics script reloaded during the soft navigation");
  assert.equal(afterGift, 1, "moving away from home sends nothing");
  assert.equal(posts.length, 2, "returning to home sends one more clean pageview");
  const p2 = JSON.parse(posts[1].body);
  console.log("D payload 2:", JSON.stringify(p2));
  assert.equal(p2.o, "/");
  assert.equal(p2.r ?? "", "", "no referrer after return");
  assert.equal(JSON.stringify(posts).includes(FAKE_TOKEN), false);
  results.D = { posts: posts.length, payload2: p2 };
  await context.close();
}

// E. pushState to "/?query" on home: the script SPA tracker fires but the filter drops it
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(posts.length, 1);
  assert.equal(scriptRequests.length, 1);
  await page.evaluate(() => {
    window.history.pushState({}, "", "/?utm_source=fake");
  });
  await page.waitForTimeout(1500);
  console.log("E posts after pushState to /?utm_source=fake:", posts.length);
  assert.equal(posts.length, 1, "query string pageview must be dropped, not sent");
  results.E = { posts: posts.length };
  await context.close();
}

for (const suffix of ["?utm_source=fake", "#frag"]) {
  const { context, page, posts } = await open();
  await page.goto(new URL("/" + suffix, base).href, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(posts.length, 0, "direct query/hash must be dropped");
  await context.close();
}
await browser.close();
console.log("analytics-homepage OK", JSON.stringify(results, null, 2));
