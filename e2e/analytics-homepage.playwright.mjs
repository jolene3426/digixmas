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
// The script refuses to report when navigator.webdriver is true or the UA
// contains "Headless", so we use a normal iPhone Safari UA, clear webdriver
// and launch with --disable-blink-features=AutomationControlled.
//
// Scenarios:
//   A. direct clean home: one POST, o = `${origin}/`, no query/hash, no r
//   B. query/hash home (`/?utm_source=ig`, `/#frag`): one POST each, o = `${origin}/`, no query/hash
//   C. cross-site referrer (Threads -> home): one POST, o = `${origin}/`, r carries the external referrer
//   D. receiver gift page directly: no script, no POST, window.va undefined
//   E. receiver gift page -> home via a full page load: one POST, o = `${origin}/`, no token anywhere
//   F. home -> receiver gift page -> back home (soft history navigation):
//      moving away sends nothing, returning sends one clean home pageview
//   G. pushState on home: the script's SPA tracker only re-fires for path
//      changes, so `/?utm_source=fake` and `#frag` stay one pageview, while
//      `/gift/<token>` fires and the filter drops it (no token leaves)
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const base = process.env.PREVIEW_URL;
if (!base) throw new Error("PREVIEW_URL required");
const origin = new URL(base).origin;
const HOME = `${origin}/`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
const FAKE_TOKEN = "fake-gift-token-only";

const SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const browser = await chromium.launch({
  headless: true,
  executablePath,
  args: ["--disable-blink-features=AutomationControlled"],
});

async function open() {
  const context = await browser.newContext({
    userAgent: SAFARI_UA,
    viewport: { width: 393, height: 852 },
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
  });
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
    if (
      /\/(?:[0-9a-f]{16}|_vercel\/insights|v1)\/script\.js$/.test(path) ||
      new URL(u).hostname === "va.vercel-scripts.com"
    ) {
      scriptRequests.push(u);
    }
    await route.continue();
  });
  const page = await context.newPage();
  return { context, page, scriptRequests, posts };
}

function assertCleanHomePayload(post) {
  const p = JSON.parse(post.body);
  assert.equal(p.o, HOME, "o is the full home url");
  assert.match(p.o, /^https?:\/\//);
  assert.equal(p.o.includes("?"), false, "no query in o");
  assert.equal(p.o.includes("#"), false, "no hash in o");
  assert.equal(new URL(p.o).pathname, "/");
  assert.equal(JSON.stringify(p).includes(FAKE_TOKEN), false, "no gift token in payload");
  return p;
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
  const p = assertCleanHomePayload(posts[0]);
  console.log("A payload:", JSON.stringify(p));
  assert.equal(p.r ?? "", "", "no referrer sent on a direct visit");
  results.A = { posts: posts.length, payload: p };
  await context.close();
}

// B. direct home with query / hash
for (const suffix of ["?utm_source=ig", "?utm_source=fake&x=1", "#frag", "?x=1#frag"]) {
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(new URL("/" + suffix, base).href, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  console.log("B", suffix, "script:", scriptRequests.length, "posts:", posts.length);
  assert.equal(scriptRequests.length, 1, `home${suffix} loads the script once`);
  assert.equal(posts.length, 1, `home${suffix} sends one pageview`);
  const p = assertCleanHomePayload(posts[0]);
  assert.equal(JSON.stringify(p).includes("utm_source"), false);
  results[`B${suffix}`] = { posts: posts.length, payload: p };
  await context.close();
}

// C. external referrer (Threads -> home)
{
  const { context, page, scriptRequests, posts } = await open();
  await page.route("https://www.threads.net/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<html><body><a id="go" href="${HOME}">go</a></body></html>`,
    }),
  );
  await page.goto("https://www.threads.net/", { waitUntil: "load" });
  await page.click("#go");
  await page.waitForLoadState("load");
  await page.waitForTimeout(2000);
  assert.equal(scriptRequests.length, 1);
  assert.equal(await page.evaluate(() => document.referrer), "https://www.threads.net/");
  assert.equal(posts.length, 1, "home pageview from an external referrer is sent");
  const p = assertCleanHomePayload(posts[0]);
  console.log("C payload:", JSON.stringify(p));
  assert.equal(p.r, "https://www.threads.net/", "external referrer is carried in r");
  results.C = { posts: posts.length, payload: p };
  await context.close();
}

// Cross-site full referrer from a different deployment must stay private.
{
  const { context, page, scriptRequests, posts } = await open();
  const source = `https://preview.test/gift/${FAKE_TOKEN}`;
  await page.route(source, (route) => route.fulfill({
    contentType: "text/html",
    headers: { "Referrer-Policy": "unsafe-url" },
    body: `<a id="go" href="${HOME}">go</a>`,
  }));
  await page.goto(source);
  await page.click("#go");
  await page.waitForURL(HOME);
  await page.waitForTimeout(2000);
  assert.equal(await page.evaluate(() => document.referrer), source);
  assert.equal(scriptRequests.length, 1);
  assert.equal(posts.length, 0);
  await context.close();
}

// D. direct receiver gift page — nothing
{
  const { context, page, scriptRequests, posts } = await open();
  const resp = await page.goto(`${base}/gift/${FAKE_TOKEN}`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  console.log("D status", resp?.status(), "script:", scriptRequests.length, "posts:", posts.length);
  assert.equal(resp?.status(), 200, "preview gift page exists");
  assert.equal(scriptRequests.length, 0, "receiver page must not load analytics");
  assert.equal(posts.length, 0, "receiver page must not send analytics");
  assert.equal(await page.evaluate(() => typeof window.va), "undefined", "receiver page never initialises analytics");
  results.D = { status: resp?.status(), script: scriptRequests.length, posts: posts.length };
  await context.close();
}

// E. receiver gift page -> home via a full page load
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/gift/${FAKE_TOKEN}`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  const ref = new URL("/gift/" + FAKE_TOKEN, base).href;
  await page.goto(HOME, { referer: ref, waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(scriptRequests.length, 1);
  assert.equal(await page.evaluate(() => document.referrer), ref);
  assert.equal(posts.length, 1, "referrer-bearing home landing is sent");
  const p = assertCleanHomePayload(posts[0]);
  assert.equal(p.r ?? "", "", "same-site referrer is omitted by the script");
  results.E = { posts: posts.length, payload: p };
  await context.close();
}

// F. home -> receiver gift page -> back home (soft history navigation)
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
  console.log("F posts after gift:", afterGift, "after back:", posts.length, "scripts:", scriptRequests.length);
  assert.equal(scriptRequests.length, 1, "no analytics script reloaded during the soft navigation");
  assert.equal(afterGift, 1, "moving away from home sends nothing");
  assert.equal(posts.length, 2, "returning to home sends one clean pageview");
  const p2 = assertCleanHomePayload(posts[1]);
  assert.equal(p2.r ?? "", "", "no referrer after return");
  results.F = { posts: posts.length, payload2: p2 };
  await context.close();
}

// G. pushState on home: query/hash stay one pageview; a pushed gift path fires
//    the SPA tracker but the filter drops it, so no token ever leaves.
{
  const { context, page, scriptRequests, posts } = await open();
  await page.goto(`${base}/`, { waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert.equal(posts.length, 1);
  assert.equal(scriptRequests.length, 1);
  await page.evaluate(() => {
    window.history.pushState({}, "", "/?utm_source=fake");
    window.history.pushState({}, "", "/#frag");
  });
  await page.waitForTimeout(1500);
  assert.equal(posts.length, 1, "query/hash pushState does not add a pageview or leak them");
  await page.evaluate((tok) => {
    window.history.pushState({}, "", "/gift/" + tok);
  }, FAKE_TOKEN);
  await page.waitForTimeout(1500);
  console.log("G posts after pushState to /?utm_source=fake, #frag, /gift/<token>:", posts.length);
  assert.equal(posts.length, 1, "gift pushState is dropped by the filter");
  assert.equal(JSON.stringify(posts).includes(FAKE_TOKEN), false, "gift token never leaves");
  assert.equal(JSON.stringify(posts).includes("utm_source"), false);
  results.G = { posts: posts.length, payload: assertCleanHomePayload(posts[0]) };
  await context.close();
}

await browser.close();
console.log("analytics-homepage OK", JSON.stringify(results, null, 2));
