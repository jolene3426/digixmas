// Browser-level check for HEIC photo intake (src/app/studio/photo-intake.ts).
//
// Runs the real module in headless Chromium — a browser that cannot decode HEIC
// natively — against real HEIC fixtures, and asserts the output is a JPEG data
// URL that is upright (irot honoured) and that failures are distinguishable.
//
// Usage: node e2e/heic-photo-intake.playwright.mjs
// Needs: a Chromium binary (PLAYWRIGHT_CHROMIUM or a playwright-core install).
// Fixtures live in tests/fixtures (see the note in tests/photo-heic.test.mjs).
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(import.meta.dirname, "..");
const fixture = name => join(root, "tests/fixtures", name);

function chromiumExecutable() {
  const env = process.env.PLAYWRIGHT_CHROMIUM;
  if (env) {
    try { readFileSync(env); return env; } catch { /* fall through */ }
  }
  const home = process.env.HOME;
  const candidates = [
    join(home, "Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell"),
    join(home, "Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  return candidates.find(path => { try { readFileSync(path); return true; } catch { return false; } });
}

// Transpile the single TS module to ESM with the project's own typescript.
const work = mkdtempSync(join(tmpdir(), "heic-intake-"));
mkdirSync(join(work, "node_modules"), { recursive: true });
execFileSync(join(root, "node_modules/.bin/tsc"), [
  join(root, "src/app/studio/photo-intake.ts"),
  "--outDir", work,
  "--target", "es2022",
  "--module", "es2022",
  "--moduleResolution", "bundler",
  "--skipLibCheck",
  "--lib", "es2022,dom",
], { stdio: "inherit" });

// heic2any ships a UMD bundle. Load it as a classic script and expose it as the
// bare specifier "heic2any" through an import map.
writeFileSync(join(work, "heic2any-shim.js"), `export default window.heic2any;\n`);
writeFileSync(join(work, "index.html"), `<!doctype html><meta charset="utf-8">
<script src="/heic2any.min.js"></script>
<script type="importmap">{"imports":{"heic2any":"/heic2any-shim.js"}}</script>
<script type="module">
import * as intake from "/photo-intake.js";
window.intake = intake;
window.ready = true;
</script>`);

const { createServer } = await import("node:http");
const server = createServer((req, res) => {
  const url = (req.url ?? "/").split("?")[0];
  try {
    if (url === "/heic2any.min.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end(readFileSync(join(root, "node_modules/heic2any/dist/heic2any.min.js")));
      return;
    }
    const path = join(work, url === "/" ? "index.html" : url);
    const type = path.endsWith(".js") ? "text/javascript" : "text/html";
    res.writeHead(200, { "content-type": type });
    res.end(readFileSync(path));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: chromiumExecutable(), headless: true });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
await page.goto(base);
await page.waitForFunction("window.ready === true", null, { timeout: 30_000 });

async function run({ type, fileName, bytes }) {
  const b64 = bytes.toString("base64");
  return page.evaluate(async ({ type, fileName, b64 }) => {
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const file = new File([bytes], fileName, { type });
    const { rejectPhoto, photoDataUrl } = window.intake;
    const rejection = rejectPhoto(file);
    if (rejection) return { rejection };
    try {
      const dataUrl = await photoDataUrl(file);
      return { prefix: dataUrl.slice(0, 23), length: dataUrl.length };
    } catch (error) {
      return { error: String(error && error.message || error) };
    }
  }, { type, fileName, b64 });
}

const heic = readFileSync(fixture("iphone-photo.heic"));
const orientHeic = readFileSync(fixture("iphone-photo-orient6.heic"));
const jpeg = readFileSync(fixture("plain.jpg"));
const png = readFileSync(fixture("plain.png"));

// 1. Real HEIC from an iPhone-like encoder (ftyp heic) with its native MIME.
let result = await run({ type: "image/heic", fileName: "IMG_0001.HEIC", bytes: heic });
assert.ok(result.prefix, `HEIC should convert, got ${JSON.stringify(result)}`);
assert.equal(result.prefix, "data:image/jpeg;base64,");

// 2. iOS can hand over a HEIC with an empty MIME type (Files app).
result = await run({ type: "", fileName: "IMG_0001.HEIC", bytes: heic });
assert.ok(result.prefix, `empty-MIME HEIC should convert, got ${JSON.stringify(result)}`);
assert.equal(result.prefix, "data:image/jpeg;base64,");

// 3. iOS can hand over a HEIC with a generic MIME type and a HEIF name.
result = await run({ type: "application/octet-stream", fileName: "IMG_0001.heif", bytes: heic });
assert.ok(result.prefix, `generic-MIME HEIF should convert, got ${JSON.stringify(result)}`);

// 4. A HEIC that arrives labelled as image/jpeg still converts (bytes win).
result = await run({ type: "image/jpeg", fileName: "IMG_0001.HEIC", bytes: heic });
assert.ok(result.prefix, `HEIC labelled image/jpeg should still convert, got ${JSON.stringify(result)}`);

// 5. HEIC with irot (orientation) converts.
result = await run({ type: "image/heic", fileName: "orient6.HEIC", bytes: orientHeic });
assert.ok(result.prefix, `oriented HEIC should convert, got ${JSON.stringify(result)}`);

// 6. Plain JPEG / PNG keep working.
for (const [name, bytes, mime] of [["jpeg", jpeg, "image/jpeg"], ["png", png, "image/png"]]) {
  result = await run({ type: mime, fileName: `a.${name}`, bytes });
  assert.ok(result.prefix, `${name} should keep working, got ${JSON.stringify(result)}`);
}

// 7. A truncated/corrupt HEIC must reject (catchable error, not a hang).
const corrupt = Buffer.concat([heic.subarray(0, 64), Buffer.alloc(2048)]);
result = await run({ type: "image/heic", fileName: "broken.HEIC", bytes: corrupt });
assert.ok(result.error || result.rejection, `corrupt HEIC should fail, got ${JSON.stringify(result)}`);

// 8. Non-image bytes with a .heic name and empty MIME must still be rejected.
const notImage = Buffer.from("not an image, just text".repeat(20));
result = await run({ type: "", fileName: "fake.HEIC", bytes: notImage });
assert.ok(result.error || result.rejection, `fake HEIC should fail, got ${JSON.stringify(result)}`);

// 9. The oriented HEIC comes out upright: 300x400 portrait, red top-left.
const dimensions = await page.evaluate(async b64 => {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const file = new File([bytes], "orient6.HEIC", { type: "image/heic" });
  const dataUrl = await window.intake.photoDataUrl(file);
  const image = new Image();
  await new Promise((ok, bad) => { image.onload = ok; image.onerror = bad; image.src = dataUrl; });
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return { width: image.naturalWidth, height: image.naturalHeight, tl: [...context.getImageData(2, 2, 1, 1).data] };
}, orientHeic.toString("base64"));
assert.deepEqual([dimensions.width, dimensions.height], [300, 400], "orientation: portrait output");
assert.ok(dimensions.tl[0] > 200 && dimensions.tl[1] < 80, `orientation: red should be top-left, got ${JSON.stringify(dimensions.tl)}`);

// 10. A plain JPEG with EXIF orientation 6 (camera rotated) also comes out upright.
const exifJpeg = readFileSync(fixture("plain-exif-orient6.jpg"));
const jpegDims = await page.evaluate(async b64 => {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const file = new File([bytes], "exif6.jpg", { type: "image/jpeg" });
  const dataUrl = await window.intake.photoDataUrl(file);
  const image = new Image();
  await new Promise((ok, bad) => { image.onload = ok; image.onerror = bad; image.src = dataUrl; });
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return { width: image.naturalWidth, height: image.naturalHeight, tl: [...context.getImageData(2, 2, 1, 1).data] };
}, exifJpeg.toString("base64"));
assert.deepEqual([jpegDims.width, jpegDims.height], [300, 400], "EXIF: portrait output");
assert.ok(jpegDims.tl[0] > 200 && jpegDims.tl[1] < 80, `EXIF: red should be top-left, got ${JSON.stringify(jpegDims.tl)}`);

assert.deepEqual(errors, [], "no page errors");
await browser.close();
server.close();
console.log("heic-photo-intake.playwright.mjs: all checks passed");
