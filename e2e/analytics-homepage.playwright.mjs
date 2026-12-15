// Opt-in check for the homepage-only Vercel Web Analytics change.
//
// Run against an isolated Preview with fake data:
//   PREVIEW_URL=https://... PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/... \
//     node e2e/analytics-homepage.playwright.mjs
//
// The Vercel analytics script is replaced with an in-page stand-in so no
// analytics request leaves the browser. We assert what the page *asks* the
// script to send (window.vaq) and whether the script tag is loaded at all:
//   A. opening "/" directly loads the script, sets up beforeSend, and sends
//      exactly one pageview for "/" — no query string, no hash
//   B. opening a receiver gift page directly loads no analytics script and
//      queues nothing
//   C. navigating from a receiver gift link to "/" loads the script only on
//      home and sends one pageview for "/"; document.referrer is blank, and
//      no queued payload or request URL contains the gift token
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const base = process.env.PREVIEW_URL;
if (!base) throw new Error("PREVIEW_URL required");
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

const FAKE_TOKEN = "fake-gift-token-analytics-e2e-only";

// Records what the page asks the analytics script to do. Emulates the real
// script: a pageview is sent on load and on history changes, passed through
// the registered beforeSend filter. Nothing is sent over the network.
const FAKE_SCRIPT = `
(function () {
  window.__vaEvents = [];
  var beforeSend = null;
  window.__vaHandler = function (name, data) {
    if (name === "beforeSend") { beforeSend = data; return; }
    window.__vaEvents.push({ name: name, data: data, beforeSend: !!beforeSend });
  };
  var q = window.vaq || [];
  window.va = function () {
    var a = [].slice.call(arguments);
    window.__vaHandler(a[0], a[1]);
  };
  for (var i = 0; i < q.length; i++) window.__vaHandler(q[i][0], q[i][1]);
  q.length = 0;
})();
`;

async function open(initialUrl) {
  const browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext();
  const scriptRequests = [];
  await context.route("**/script.js", async (route) => {
    scriptRequests.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_SCRIPT });
  });
  const page = await context.newPage();
  const resp = await page.goto(initialUrl, { waitUntil: "load" });
  await page.waitForTimeout(2500);
  return { browser, context, page, scriptRequests, resp };
}

// A. direct home with query + hash
{
  const { browser, page, scriptRequests } = await open(`${base}/?utm_source=fake&x=1#frag`);
  console.log("A script requests:", scriptRequests.length);
  assert.equal(scriptRequests.length, 1, "home should load the analytics script once");
  const events = await page.evaluate(() => window.__vaEvents || null);
  console.log("A events:", JSON.stringify(events));
  assert.ok(Array.isArray(events), "analytics script handler ran on home");
  const pv = events.filter((e) => e.name === "pageview");
  assert.equal(pv.length, 1, "exactly one pageview on direct home");
  assert.equal(pv[0].data.route, "/", "route is the clean home path");
  assert.ok(!JSON.stringify(events).includes("utm_source"), "no query in event");
  assert.ok(!JSON.stringify(events).includes("frag"), "no hash in event");
  assert.equal(pv[0].beforeSend, true, "pageview goes through the beforeSend filter");
  // the filter itself (unit tested) maps it to the clean home event
  const { homepageEvent } = await import("../src/app/home-analytics.ts");
  assert.deepEqual(homepageEvent({ type: "pageview", url: `${base}/?utm_source=fake#frag` }), {
    type: "pageview",
    url: "/",
  });
  await browser.close();
}

// B. direct receiver gift page — nothing
{
  const { browser, page, scriptRequests, resp } = await open(`${base}/gift/${FAKE_TOKEN}`);
  console.log("B status", resp?.status(), "script requests:", scriptRequests.length);
  assert.equal(scriptRequests.length, 0, "receiver page must not load analytics");
  const events = await page.evaluate(() => window.__vaEvents || null);
  assert.equal(events, null, "receiver page never queues an event");
  await browser.close();
}

// C. receiver gift page -> navigates to home
{
  const { browser, page, scriptRequests } = await open(`${base}/gift/${FAKE_TOKEN}`);
  assert.equal(scriptRequests.length, 0, "receiver page stays silent before navigating");
  console.log("C clicking link to /");
  const link = page.locator('a[href="/"]').first();
  if ((await link.count()) > 0) await link.click();
  else
    await page.evaluate(() => {
      const a = document.createElement("a");
      a.href = "/";
      a.click();
    });
  await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 });
  await page.waitForTimeout(2500);
  console.log("C script requests:", scriptRequests.length);
  assert.equal(scriptRequests.length, 1, "home after navigation loads the script once");
  const events = await page.evaluate(() => window.__vaEvents || null);
  console.log("C events:", JSON.stringify(events));
  assert.ok(Array.isArray(events), "handler ran on home");
  const pv = events.filter((e) => e.name === "pageview");
  assert.equal(pv.length, 1, "one pageview after navigating to home");
  assert.equal(pv[0].data.route, "/");
  const docRef = await page.evaluate(() => document.referrer);
  console.log("C document.referrer:", JSON.stringify(docRef));
  assert.equal(docRef, "", "document.referrer is blank on home after navigating from a gift");
  const dump = JSON.stringify({
    events,
    scriptRequests,
    href: await page.evaluate(() => location.href),
  });
  assert.ok(!dump.includes(FAKE_TOKEN), "gift token must never appear in analytics input");
  await browser.close();
}

console.log("analytics-homepage OK");
