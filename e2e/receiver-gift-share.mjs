import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";
import sharp from "sharp";

// Run after npm run build in a credential-free worktree. All APIs and photos
// are local fixtures; native sharing is simulated and no message is sent.
assert(!existsSync(".env.local"), "Use a worktree without .env.local");
assert.equal(process.env.DATABASE_URL, undefined);
const output = process.env.UI_SCREENSHOTS || "output/playwright/gift-share";
await mkdir(output, { recursive: true });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "0"], {
  env: { PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", REMINDER_EMAIL_ENABLED: "false" },
  stdio: ["ignore", "pipe", "inherit"],
});
const origin = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Error("Local server did not start")), 20000);
  let output = "";
  server.on("error", reject);
  server.on("exit", code => { clearTimeout(timer); reject(Error(`Server exited: ${code}`)); });
  server.stdout.on("data", chunk => {
    output += chunk;
    const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (url && output.includes("Ready")) { clearTimeout(timer); resolve(url); }
  });
});
const photos = await Promise.all([[1638, 2048], [2048, 1638], [2048, 2048], [1638, 2048]].map(([width, height]) =>
  sharp({ create: { width, height, channels: 3, background: "#00e0e0" } }).png().toBuffer()));

const referencePixels = new Map();
async function checkJpeg(bytes, label, photoExpected = true) {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let photoPixels = 0, artworkPixels = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] < 60 && data[i + 1] > 160 && data[i + 2] > 160) photoPixels++;
    const x = i / info.channels % info.width, y = Math.floor(i / info.channels / info.width);
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (x > info.width * .1 && x < info.width * .9 && y > info.height * .2 && y < info.height * .8
      && (r > 210 && g > 180 && b > 100 || r < 90 && g < 140 && b < 180 || r > 90 && g < r * .75 && b < g * .85)) artworkPixels++;
  }
  if (photoExpected) assert(photoPixels > 10000, `${label}: exported JPEG is missing the photo (${photoPixels} cyan pixels)`);
  assert(artworkPixels > 5000, `${label}: exported JPEG is missing its frame or gift artwork`);
  const key = label.replace(/^(chromium|webkit)-/, "");
  if (label.startsWith("chromium-")) referencePixels.set(key, photoPixels);
  if (photoExpected && label.startsWith("webkit-") && referencePixels.has(key)) {
    assert(Math.abs(photoPixels / referencePixels.get(key) - 1) < .02, `${label}: photo crop area differs from Chromium by more than 2%`);
  }
  console.log("PASS", label, { photoPixels, artworkPixels, width: info.width, height: info.height });
}

async function download(page, action, label, photoExpected = true) {
  const pending = page.waitForEvent("download");
  await action();
  const file = join(output, `${label}.jpg`);
  await (await pending).saveAs(file);
  await checkJpeg(await readFile(file), label, photoExpected);
}

async function verify(browser, base, engine, lang, frame, width, height) {
  const label = `${engine}-${lang}-${frame}-${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, reducedMotion: "reduce", timezoneId: "Asia/Taipei" });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript(lang => {
    localStorage.setItem("digixmas-lang", lang);
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  }, lang);
  await page.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  let giftType = "photo";
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const fixtures = {
      "/api/invites": { calendarId: "abcdefghijk2", action: "enter", accountEmail: "recipient@example.invalid" },
      "/api/profile": { name: "Mia" },
      "/api/gift/recipient": {
        action: "enter", startEarly: true, recipientName: "Mia", previewTestDate: "2026-12-20T04:00:00Z",
        settings: { timezone: "Asia/Taipei", email_consent: false },
        days: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, date: `2026-12-${14 + i}`, type: giftType, unlocked: true,
          text: "A warm winter wish", details: { frame: i % 4, signature: "Sam", caption: lang === "zh" ? "Yo聖誕節快到了！" : "Christmas is coming!" }, mediaAvailable: true,
          openedAt: "2026-12-20T01:00:00Z", hangingAt: "2026-12-20T01:00:00Z" })),
      },
      "/api/gift/media/access/batch": { items: Array.from({ length: 7 }, (_, i) => ({ day: i + 1, url: `${base}/test-photo-${i % 4}.png`, expiresAt: "2099-01-01T00:00:00Z" })), failures: [] },
    };
    assert(path in fixtures, `Unexpected API call: ${path}`);
    return route.fulfill({ json: fixtures[path] });
  });
  let unavailable = false;
  await page.route("**/test-photo-*.png", route => unavailable ? route.fulfill({ status: 503 })
    : route.fulfill({ contentType: "image/png", body: photos[Number(new URL(route.request().url()).pathname.match(/(\d)\.png$/)[1])] }));
  await page.goto(base + "/gift/abcdefghijk2");
  await page.locator(".r05-house button").nth(frame).click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator(".v15-photo-window").evaluate(image => image.decode());
  // Capture immediately: waiting for fonts or a screenshot hides the WebKit
  // first-rasterization failure even though the original <img> has decoded.
  await download(page, () => dialog.locator(".r06-secondary").click(), label + "-download");
  await page.screenshot({ path: join(output, label + "-reveal.png") });
  const buttons = await dialog.locator(".r06-actions button").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
  assert(buttons.every(box => box.width >= 44 && box.height >= 44 && box.x >= 0 && box.right <= width && box.y >= 0 && box.bottom <= height));
  assert(buttons[0].bottom <= buttons[1].top);

  await page.evaluate(() => {
    window.sharedJpegs = [];
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    Object.defineProperty(navigator, "share", { configurable: true, value: async ({ files }) => {
      window.sharedJpegs.push(Array.from(new Uint8Array(await files[0].arrayBuffer())));
      if (window.sharedJpegs.length === 1) throw new DOMException("Activation expired", "NotAllowedError");
    } });
  });
  await dialog.locator(".r06-secondary").click();
  await dialog.getByRole("status").filter({ hasText: /圖片已準備好，請再按一次分享|Your image is ready. Tap Share again/ }).waitFor();
  await dialog.locator(".r06-secondary").click();
  await page.waitForFunction(() => window.sharedJpegs.length === 2);
  const shared = await page.evaluate(() => window.sharedJpegs);
  assert.equal(shared.length, 2);
  assert.deepEqual(shared[0], shared[1], "A fresh tap must share the prepared file without rendering it again");
  await checkJpeg(Buffer.from(shared[1]), label + "-native-share-retry");

  if (frame === 1) {
    await page.evaluate(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
    await dialog.locator(".r06-actions button").first().click();
    await page.locator(".r07-ornament .v15-photo-window").first().waitFor();
    await page.locator(".r07-ornament .v15-photo-window").evaluateAll(images => Promise.all(images.map(image => image.decode())));
    await page.getByRole("button", { name: /^(分享我的聖誕樹|Share my tree)$/ }).click();
    const share = page.locator("dialog[open]").getByRole("button", { name: /^(分享圖片|Share image)$/ });
    await share.waitFor();
    await download(page, () => share.click(), label + "-tree");

    unavailable = true;
    await page.reload();
    await page.locator(".r05-house button").nth(frame).click();
    await page.waitForFunction(() => {
      const image = document.querySelector("dialog[open] .v15-photo-window");
      return image?.complete && !image.naturalWidth;
    });
    let badDownload = false;
    page.on("download", () => { badDownload = true; });
    await dialog.locator(".r06-secondary").click();
    await dialog.getByRole("status").filter({ hasText: /無法產生分享圖片|Could not create the share image/ }).waitFor();
    assert.equal(badDownload, false, "Unavailable media must show an error instead of downloading a blank image");
    if (lang === "zh") {
      unavailable = false;
      for (const type of ["letter", "bear", "snow", "ginger"]) {
        giftType = type;
        await page.reload();
        await page.locator(".r05-house button").first().click();
        await dialog.locator(".r06-art img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
        await download(page, () => dialog.locator(".r06-secondary").click(), `${engine}-${type}`, false);
      }
    }
  }
  await context.close();
}

try {
  const base = await origin;
  for (const [name, engine] of Object.entries({ chromium, webkit })) {
    if (process.env.SHARE_BROWSER && process.env.SHARE_BROWSER !== name) continue;
    const browser = await engine.launch();
    try {
      for (const lang of ["zh", "en"]) {
        for (const [frame, width, height] of [[1, 393, 696], [0, 375, 667], [2, 393, 852], [3, 430, 932]]) {
          await verify(browser, base, name, lang, frame, width, height);
        }
      }
    } finally { await browser.close(); }
  }
} finally { server.kill(); }
