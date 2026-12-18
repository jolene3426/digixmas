import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { encode } from "next-auth/jwt";

const scratch = await mkdtemp(join(tmpdir(), "digixmas-ui-"));
const screenshots = process.env.UI_SCREENSHOTS || scratch;
await mkdir(screenshots, { recursive: true });
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "0"], {
  env: {
    PATH: process.env.PATH,
    NODE_ENV: "production",
    AUTH_SECRET: "isolated-ui-verification-session-secret",
    AUTH_TRUST_HOST: "true",
    REMINDER_EMAIL_ENABLED: "false",
    NEXT_TELEMETRY_DISABLED: "1",
  },
  stdio: ["ignore", "pipe", "inherit"],
});

function serverOrigin() {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Local UI server did not start")), 20_000);
    server.once("error", error => { clearTimeout(timeout); reject(error); });
    server.once("exit", code => { clearTimeout(timeout); reject(new Error(`Local UI server exited (${code})`)); });
    let output = "";
    server.stdout.on("data", chunk => {
      output += chunk;
      const url = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (url && output.includes("Ready")) {
        clearTimeout(timeout);
        resolve(url);
      }
    });
  });
}

const ink = "rgb(99, 57, 31)";
const ivory = "rgb(248, 246, 241)";
const shadow = "rgba(99, 57, 31, 0.25) 3px 4px 6px 0px";
const pressed = "rgba(99, 57, 31, 0.18) 1px 2px 3px 0px";

async function style(locator) {
  return locator.evaluate(element => {
    const css = getComputedStyle(element);
    return {
      outline: css.outlineStyle, outlineColor: css.outlineColor, outlineWidth: css.outlineWidth,
      background: css.backgroundColor, border: css.borderTopColor, borderWidth: css.borderTopWidth,
      borderRadius: css.borderTopLeftRadius, shadow: css.boxShadow, tap: css.webkitTapHighlightColor,
      family: css.fontFamily, weight: css.fontWeight, size: css.fontSize, lineHeight: css.lineHeight,
      width: css.width, height: css.height,
      focus: element.matches(":focus"), focusVisible: element.matches(":focus-visible"),
      focusWithin: element.matches(":focus-within"), active: element.matches(":active"), hover: element.matches(":hover"),
    };
  });
}

function noHighlight(result, allowedShadows = [shadow, pressed, "none"]) {
  assert.equal(result.outline, "none", JSON.stringify(result));
  assert(allowedShadows.includes(result.shadow), JSON.stringify(result));
}

function keyboardFocus(result) {
  assert(result.focus && result.focusVisible && result.focusWithin, JSON.stringify(result));
  assert.equal(result.outline, "solid");
  assert.equal(result.outlineWidth, "2px");
  assert.equal(result.outlineColor, ink);
}

async function actualFonts(session, selector) {
  const { root } = await session.send("DOM.getDocument");
  const { nodeId } = await session.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });
  assert(fonts.length && fonts.every(font => font.isCustomFont && font.postScriptName.startsWith("Manrope")),
    JSON.stringify(fonts));
  return fonts;
}

async function waitForLanguage(page, lang) {
  await page.locator(`.language-toggle[data-language-destination="${lang === "en" ? "zh" : "en"}"]`).waitFor();
}

async function verifyPromo(page, base, input) {
  const url = base + "/promo/ui-verification-placeholder";
  await page.route("**/api/locale", route => route.fulfill({ json: { language: "zh" } }));
  await page.route("**/api/promo/status", route => route.fulfill({ json: { state: "valid", bonusCalendars: 2 } }));
  await page.goto(url);
  await waitForLanguage(page, "zh");
  const language = page.locator(".language-toggle:visible");
  const sound = page.getByRole("button", { name: /music/ });
  const google = page.getByRole("button", { name: "Sign in with Google" });
  await google.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const session = await page.context().newCDPSession(page);
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  const buttonImage = {};
  const typography = {};
  const activate = locator => input === "touch" ? locator.tap() : locator.click();

  for (const lang of ["zh", "en"]) {
    await waitForLanguage(page, lang);
    const current = await style(google);
    assert.match(current.family, /^"Sender Manrope"/);
    assert.equal(current.weight, "400");
    assert.equal(current.size, "16px");
    assert.equal(current.lineHeight, "23.2px");
    assert.equal(current.height, "44px");
    assert.equal(current.border, "rgb(161, 47, 43)");
    assert.equal(current.background, ivory);
    assert.equal(current.shadow, shadow);
    const { family, weight, size, lineHeight, width, height } = current;
    typography[lang] = { family, weight, size, lineHeight, width, height };
    console.log(input, lang, typography[lang], await actualFonts(session, "form button[type=submit]"));
    noHighlight(await style(language));
    buttonImage[lang] = await google.screenshot({ animations: "disabled", scale: "css" });

    // Reproduce sticky :focus-visible: keyboard focus followed by a press on the same control.
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press("Tab");
    if (!(await style(language)).focus) await page.keyboard.press("Shift+Tab");
    keyboardFocus(await style(language));
    if (input === "mouse") {
      await language.hover();
      await page.mouse.down();
      try {
        const down = await style(language);
        assert(down.hover && down.active);
        assert.equal(down.shadow, pressed);
        noHighlight(down);
      } finally {
        await page.mouse.up();
      }
    } else {
      await activate(language);
    }
    const next = lang === "zh" ? "en" : "zh";
    await waitForLanguage(page, next);
    const toggled = await style(language);
    noHighlight(toggled);
    assert.equal(toggled.background, next === "en" ? ink : ivory);
    assert.equal(toggled.border, ink);
    assert.equal(toggled.tap, "rgba(0, 0, 0, 0)");
    assert.equal(toggled.borderRadius, "50%");
    await page.screenshot({ path: join(screenshots, `promo-${input}-${next}.png`), animations: "disabled" });
    const before = await sound.getAttribute("aria-pressed");
    await activate(sound);
    assert.notEqual(await sound.getAttribute("aria-pressed"), before);
    noHighlight(await style(sound));
    // Programmatic focus must preserve the pointer modality too.
    await language.focus();
    noHighlight(await style(language));
  }
  assert.deepEqual(typography.zh, typography.en);
  assert(buttonImage.en.equals(buttonImage.zh), "Google button pixels differ between languages");
  await page.goto(base + "/");
  await waitForLanguage(page, "zh");
  await page.goto(url);
  await waitForLanguage(page, "zh");
  noHighlight(await style(language));
}

async function verifyDialogs(page, base, input) {
  await page.goto(base + "/");
  const doorName = /敲一下門|Tap to knock/;
  const door = page.getByRole("button", { name: doorName });
  const openLogin = page.getByRole("dialog", { name: "Who's there?" });
  const activate = locator => input === "touch" ? locator.tap() : locator.click();
  await door.waitFor();
  await activate(door);
  await openLogin.waitFor({ timeout: 15_000 });
  const loginClose = openLogin.getByRole("button", { name: /關閉登入視窗|Close login/ });
  noHighlight(await style(loginClose));
  const submit = openLogin.locator('button[type="submit"]');
  assert(await submit.isDisabled());
  noHighlight(await style(submit));
  const terms = openLogin.getByRole("button", { name: /服務條款|Terms of Service/ });
  const legal = page.getByRole("dialog", { name: /服務條款|Terms of Service/ });
  const legalElement = page.locator('dialog[aria-label="服務條款"], dialog[aria-label="Terms of Service"]');
  const close = legal.getByRole("button", { name: /關閉|Close/, exact: true });
  await activate(terms);
  await legal.waitFor();
  const autofocus = await style(close);
  assert(autofocus.focus, JSON.stringify(autofocus));
  noHighlight(autofocus);
  await activate(close);
  await legalElement.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.textContent?.match(/服務條款|Terms of Service/));
  noHighlight(await style(terms));

  if (input === "mouse") {
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    keyboardFocus(await style(terms));
    await page.keyboard.press("Enter");
    await legal.waitFor();
    keyboardFocus(await style(close));
    await page.keyboard.press("Escape");
    await legalElement.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.textContent?.match(/服務條款|Terms of Service/));
    keyboardFocus(await style(terms));
  } else {
    await activate(terms);
    await legal.waitFor();
    noHighlight(await style(close));
    await activate(close);
    await legalElement.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.textContent?.match(/服務條款|Terms of Service/));
    noHighlight(await style(terms));
  }
  await activate(loginClose);
  await openLogin.waitFor({ state: "hidden" });
  await page.waitForFunction(name => name.test(document.activeElement?.getAttribute("aria-label") || ""), doorName);
  noHighlight(await style(door));
}

async function assertPromoLayout(heading) {
  const layout = await heading.evaluate(async element => {
    await document.fonts.ready;
    const content = element.closest("section").getBoundingClientRect();
    const logo = document.querySelector('img[alt="DigiXmas"]').getBoundingClientRect();
    return { contentTop: content.top, contentBottom: content.bottom, logoBottom: logo.bottom,
      axis: (content.left + content.right) / 2, width: window.innerWidth, height: window.innerHeight };
  });
  assert(Math.abs(layout.axis - layout.width / 2) < 1 && layout.contentTop >= layout.logoBottom &&
    layout.contentBottom <= layout.height, JSON.stringify(layout));
}

async function verifyClaimContracts(page, base) {
  const context = page.context();
  const cookie = "authjs.session-token";
  const value = await encode({ secret: "isolated-ui-verification-session-secret", salt: cookie, token: {
    sub: "creative-qa", email: "creative-qa@example.invalid", name: "Melody",
  } });
  let status = { state: "valid", bonusCalendars: 2 };
  let claimResponse = { status: 200, json: { state: "claimed", bonusCalendars: 2 } };
  let remaining = 3;
  let exempt = false;
  let claims = 0;
  const promo = base + "/promo/contract-review-placeholder";
  await page.route("**/api/promo/status", route => {
    assert.equal(route.request().method(), "POST");
    assert.deepEqual(route.request().postDataJSON(), { token: "contract-review-placeholder" });
    return route.fulfill({ json: status });
  });
  await page.route("**/api/promo/claim", route => {
    assert.deepEqual(route.request().postDataJSON(), { token: "contract-review-placeholder" });
    claims++;
    return route.fulfill(claimResponse);
  });
  await page.route("**/api/profile", route => route.fulfill({ json: { name: "Melody" } }));
  await page.route("**/api/dashboard?*", route => route.fulfill({ json: { sent: [], received: [] } }));
  await page.route("**/api/account/quota", route => route.fulfill({
    json: { limit: remaining === null ? null : 3, used: remaining === 0 ? 5 : 0, remaining, exempt },
  }));

  async function show(en, zh, name) {
    const heading = page.locator("#promo-heading");
    await heading.filter({ hasText: en }).waitFor();
    await assertPromoLayout(heading);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.screenshot({ path: join(screenshots, `contract-${name}-en-${page.viewportSize().height}.png`) });
    await page.locator(".language-toggle:visible").click();
    await heading.filter({ hasText: zh }).waitFor();
    await assertPromoLayout(heading);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.screenshot({ path: join(screenshots, `contract-${name}-tc-${page.viewportSize().height}.png`) });
    await page.locator(".language-toggle:visible").click();
    await heading.filter({ hasText: en }).waitFor();
  }

  await page.addInitScript(() => localStorage.setItem("digixmas-lang", "en"));
  await page.goto(promo);
  await page.getByRole("button", { name: "Sign in with Google" }).waitFor();
  await show("Make two more calendars on us!", /免費多做/, "logged-out");
  await context.addCookies([{ name: cookie, value, url: base }]);
  await page.reload();
  await page.getByRole("button", { name: "Claim my gift!" }).waitFor();
  await show("Make two more calendars on us!", /免費多做/, "logged-in");
  assert.equal(claims, 0, "Neither navigation nor sign-in may redeem");
  await page.getByRole("button", { name: "Claim my gift!" }).click();
  await show("Sweeet!", "太棒了！", "success");
  assert.equal(claims, 1);
  await page.getByRole("button", { name: "To my workshop" }).click();
  await page.getByText("Available: 3 calendars", { exact: true }).waitFor();
  await page.screenshot({ path: join(screenshots, `workshop-en-${page.viewportSize().height}.png`) });
  await page.locator(".language-toggle:visible").click();
  await page.getByText("可製作：3 個", { exact: true }).waitFor();
  await page.screenshot({ path: join(screenshots, `workshop-tc-${page.viewportSize().height}.png`) });
  remaining = 0;
  await page.reload();
  await page.getByText("Available: 0 calendars", { exact: true }).waitFor();
  remaining = 1;
  await page.reload();
  await page.getByText("Available: 1 calendar", { exact: true }).waitFor();
  remaining = null;
  exempt = true;
  await page.reload();
  await page.getByText("Available: unlimited", { exact: true }).waitFor();
  exempt = false;
  await page.reload();
  await page.getByRole("heading", { name: "Calendars I made:" }).waitFor();
  assert.equal(await page.getByText(/Available:|可製作：/).count(), 0);

  for (const [state, en, zh] of [
    ["expired", "Oh crumbs!", "哎呀！"],
    ["claimed", /A little\s*too late!/i, "晚了一點點！"],
    ["invalid", "Oopsie!", "哎呀！"],
    ["claimed-by-you", "Sweeet!", "太棒了！"],
  ]) {
    status = { state, bonusCalendars: state === "invalid" ? null : 2 };
    await page.goto(promo);
    await show(en, zh, state);
  }

  status = { state: "valid", bonusCalendars: 2 };
  claimResponse = { status: 409, json: { state: "account-already-used" } };
  await page.goto(promo);
  await page.getByRole("button", { name: "Claim my gift!" }).click();
  await show("You're all set!", "已經領取囉！", "account-already-used");
  await page.getByRole("button", { name: "To my workshop" }).waitFor();

  claimResponse = { status: 503, json: { error: "claim-unavailable" } };
  await page.goto(promo);
  await page.getByRole("button", { name: "Claim my gift!" }).click();
  await page.getByText("Could not claim the gift. Please try again.").waitFor();

  status = { state: "unavailable", bonusCalendars: null };
  await page.goto(promo);
  await page.getByText("Could not check this link. Please try again.").waitFor();
  status = { state: "valid", bonusCalendars: 2 };
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Claim my gift!" }).waitFor();
  console.log("PASS seven promo states and Workshop allowance (EN/TC, API fixtures)");
}

async function verifySentCalendar(browser, base) {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const cookie = "authjs.session-token";
  const value = await encode({ secret: "isolated-ui-verification-session-secret", salt: cookie,
    token: { sub: "sender-qa", email: "sender@example.invalid", name: "Sam" } });
  await context.addCookies([{ name: cookie, value, url: base }]);
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("digixmas-lang", "en");
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => { window.copiedLink = text; },
    } });
  });
  const code = "abcdefghijk2";
  let savedFlexible = false;
  const writes = [];
  const gifts = ["letter", "photo", "ginger", "snow", "bear", "letter", "photo"].map(type => ({
    type, text: "December letter", signature: "Sam",
    photo: type === "photo" ? "/v14/sender-preview/tree.png" : undefined,
    audio: type === "bear" ? "/audio/sfx-door-knock-boost.flac" : undefined,
  }));
  await page.route("**/api/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") writes.push(path);
    const fixtures = {
      "/api/profile": { name: "Sam" },
      "/api/dashboard": { sent: [{ id: "1", recipientName: "Mia", shareKey: code, status: "shared" }], received: [] },
      "/api/account/quota": { limit: 1, used: 1, remaining: 0, exempt: false },
      "/api/gift/sender-preview": { recipient: "Mia", gifts, expired: false, startEarly: savedFlexible },
    };
    return route.fulfill({ json: fixtures[path] ?? {} });
  });
  await page.goto(base + "/studio");
  const card = page.getByRole("button", { name: /Mia/ });
  await card.click();
  const recipient = page.locator(".s06-recipient");
  await page.locator('.s06-house img[src*="house-closed.webp"]').waitFor();
  assert.equal(await recipient.locator("dd").innerText(), "Mia");
  assert.equal(await page.locator(".s06-preview :is(form, input, [contenteditable])").count(), 0);
  const titles = {
    letter: ["Ooh, a letter!", "哇，是一封信！"],
    photo: ["Aww, a photo!", "是一張照片！"],
    bear: ["Eep, a teddy bear!", "是 teddy 耶！"],
    snow: ["Wow, a snow globe!", "哇，是雪花球！"],
    ginger: ["Yum, gingerbread!", "是薑餅人！"],
  };
  const prompts = {
    bear: ["Tap to listen", "點一下，聽聽看"],
    snow: ["Tap to shake", "點一下，搖一搖"],
    ginger: ["Tap to poke", "點一下，戳戳看"],
  };
  for (const language of [0, 1]) {
    if (language) await page.locator(".language-toggle:visible").click();
    const share = page.getByRole("button", { name: language ? "分享連結" : "Share link" });
    await share.waitFor();
    assert.equal(await recipient.locator("dt").innerText(), language ? "收件人" : "Recipient");
    await recipient.locator("dd").click();
    assert.equal(await recipient.evaluate(element => element.contains(document.activeElement)), false);
    await page.keyboard.type("New recipient");
    assert.equal(await recipient.locator("dd").innerText(), "Mia");
    for (const [index, gift] of gifts.entries()) {
      const drawer = page.locator(".s06-drawer").nth(index);
      await drawer.click();
      const dialog = page.getByRole("dialog", { name: titles[gift.type][language], exact: true });
      const art = dialog.locator(`[data-gift="${gift.type}"]`);
      await art.waitFor();
      const heading = await dialog.getByRole("heading").boundingBox();
      const panel = await dialog.boundingBox();
      assert(panel.width >= 320 && panel.width <= 343);
      assert(heading.width > 1 && heading.height > 1);
      assert.equal(await art.evaluate(element => getComputedStyle(element).rotate), index % 2 ? "9deg" : "-9deg");
      assert.equal(await dialog.locator(".r06-actions").count(), 0);
      if (gift.type === "letter") assert.match(await dialog.innerText(), /December letter/);
      if (gift.type === "photo") await dialog.locator(".v15-photo-window").evaluate(img => img.decode());
      if (prompts[gift.type]) {
        const interact = dialog.locator(".r06-interactive");
        assert.equal(await interact.getAttribute("aria-label"), prompts[gift.type][language]);
        await interact.click();
        assert(await dialog.isVisible());
        if (gift.type === "bear") {
          await page.waitForFunction(() => document.querySelector("dialog[open] audio")?.currentTime > 0);
        } else {
          assert(await interact.evaluate(button => button.getAnimations().length > 0));
          if (gift.type === "ginger") {
            await dialog.locator(".r07-poke-prompt").click();
            assert(await interact.evaluate(button => button.getAnimations().length > 0));
          }
        }
      } else {
        await page.mouse.click(panel.x + panel.width / 2, panel.y + panel.height / 2);
        assert(await dialog.isVisible());
      }
      await page.mouse.click(panel.x / 2, panel.y + panel.height / 2);
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await recipient.locator("dd").innerText(), "Mia");
      await drawer.click();
      await dialog.waitFor();
      await dialog.locator(".v15-close").click();
      await dialog.waitFor({ state: "hidden" });
    }
  }
  await page.locator(".s06-tabs button").last().click();
  assert.equal(await page.locator(".s06-ornament:visible").count(), 7);
  await page.locator(".s06-form button").click();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "userAgent", { value: "iPhone" });
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: async ({ url }) => {
      window.sharedLink = url;
      throw new DOMException("Cancelled", "AbortError");
    } });
  });
  await page.locator(".share-link-group button.v15-primary").click();
  await page.locator(".share-copy-current").filter({ hasText: /快去發給你朋友！|Send it to your friend!/ }).waitFor();
  assert.equal(await page.evaluate(() => window.sharedLink === window.copiedLink), true);
  await page.getByRole("button", { name: /回到我的工作坊|Back to my workshop/ }).click();
  savedFlexible = true;
  await card.click();
  await recipient.waitFor();
  await page.locator('.s06-house img[src$="house-countdown-closed.webp"]').waitFor();
  assert.equal(await page.evaluate(() => new URL(window.copiedLink).pathname), "/gift/" + code);
  assert.deepEqual(writes, []);
  await context.close();
}

async function verifyPackedHouse(browser, base) {
  for (const lang of ["en", "zh"]) {
    const context = await browser.newContext({ timezoneId: "Asia/Taipei", reducedMotion: "reduce" });
    const cookie = "authjs.session-token";
    const value = await encode({ secret: "isolated-ui-verification-session-secret", salt: cookie,
      token: { sub: "packing-qa", email: "sender@example.invalid", name: "Sam" } });
    await context.addCookies([{ name: cookie, value, url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.clock.setFixedTime(new Date("2026-12-20T01:00:00Z"));
    await page.addInitScript(value => localStorage.setItem("digixmas-lang", value), lang);
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      const fixtures = {
        "/api/profile": { name: "Sam" },
        "/api/dashboard": { sent: [], received: [] },
        "/api/account/quota": { limit: 1, used: 0, remaining: 1, exempt: false },
        "/api/gift/submissions": { status: "preparing" },
      };
      return route.fulfill({ json: fixtures[path] ?? {} });
    });
    await page.goto(base + "/studio?create=1");
    for (let i = 0; i < 7; i++) {
      await page.getByRole("button", { name: /＋ (小東西|Trinket)/ }).click();
      await page.locator(".v15-trinket-options button").nth(1).click();
      await page.getByRole("button", { name: /^(完成|Done!)$/ }).click();
    }
    await page.getByRole("button", { name: /下一步：調整送禮順序|Next: Arrange gifts/ }).click();
    await page.locator(".s05-packed").waitFor();
    assert.equal(await page.locator(".countdown-options").count(), 0);
    assert.equal(await page.locator(".s05-date").first().innerText(), "Day 1");
    const sizes = [[375,667], [393,696], [393,852], [430,932]];
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => document.fonts.ready);
      const note = await page.locator(".s05-packed").boundingBox();
      const next = await page.locator(".s05-next button").boundingBox();
      assert(note.y + note.height <= next.y + 1 && note.x >= 0 && note.x + note.width <= width + 1);
      await page.screenshot({path:join(screenshots, `packed-order-${lang}-${height}.png`), animations:"disabled"});
    }
    await page.locator(".s05-next button").click();
    const house = page.locator('.s06-house img[src$="house-countdown-closed.webp"]');
    await house.waitFor();
    await house.evaluate(image => image.decode());
    const drawers = page.locator(".s06-drawer");
    assert.equal(await drawers.count(), 7);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const boxes = await drawers.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
      for (const [i, b] of boxes.entries()) {
        assert(b.left >= 0 && b.right <= width && b.width > 0 && b.height > 0);
        assert(!boxes.slice(i+1).some(o => b.left < o.right - 0.5 && o.left < b.right - 0.5 && b.top < o.bottom - 0.5 && o.top < b.bottom - 0.5));
      }
      await page.screenshot({path:join(screenshots, `packed-preview-${lang}-${height}.png`), animations:"disabled"});
    }
    for (let i = 0; i < 7; i++) {
      assert.equal(await drawers.nth(i).getAttribute("aria-label"), "Day " + (i+1));
      await drawers.nth(i).click();
      const open = page.locator('.s06-house img[src$="house-countdown-open.webp"]');
      await open.evaluate(image => image.decode());
      assert.match(await open.evaluate(image => getComputedStyle(image).clipPath), /^inset/);
      assert.equal(await page.locator(".s06-open-drawer").count(), 0);
      await drawers.nth(i).click();
    }
    await context.close();
  }
  console.log("PASS packed countdown sender artwork and seven drawers (EN/TC)");
}

async function verifyAutomaticCountdown(browser, base) {
  for (const lang of ["en", "zh"]) {
    for (const [flexible, packed] of [[true, false], [false, false], [true, true]]) {
      const context = await browser.newContext({ viewport: { width: 393, height: 852 }, timezoneId: packed ? "America/Los_Angeles" : "Asia/Taipei" });
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      await page.addInitScript(value => localStorage.setItem("digixmas-lang", value), lang);
      let claimed = false;
      let confirmations = 0;
      let selectionRequests = 0;
      const code = "abcdefghijk2";
      await page.route("**/api/invites", route => route.fulfill({ json: {
        calendarId: code, action: claimed ? "enter" : "claim", accountEmail: "recipient@example.invalid",
      } }));
      await page.route("**/api/profile", route => route.fulfill({ json: { name: "Mia" } }));
      await page.route("**/api/gift/start", route => {
        selectionRequests++;
        return route.fulfill({ status: 410 });
      });
      await page.route("**/api/gift/recipient", route => {
        const request = route.request().postDataJSON();
        if (request.expectedAccountEmail) {
          assert.equal(request.expectedAccountEmail, "recipient@example.invalid");
          confirmations++;
        }
        claimed = true;
        return route.fulfill({ json: {
          action: "enter", startEarly: flexible, recipientName: "Mia", previewTestDate: packed ? "2026-12-21T16:01:00Z" : "2026-12-14T04:00:00Z",
          settings: { email_consent: false, timezone: "Asia/Taipei" },
          days: Array.from({ length: 7 }, (_, i) => ({
            day: i + 1, date: "2026-12-" + ((packed ? 20 : flexible ? 14 : 19) + i),
            type: "letter", text: flexible && i < (packed ? 3 : 1) ? "A warm winter wish" : null,
            unlocked: flexible && i < (packed ? 3 : 1), openedAt: null, hangingAt: null,
          })),
        } });
      });
      await page.goto(base + "/gift/" + code);
      await page.getByRole("button", { name: lang === "zh" ? "確認領取" : "Confirm & claim" }).click();
      const destination = page.locator(flexible ? ".r05-calendar" : ".r04-early");
      async function verifyDestination() {
        await destination.waitFor();
        assert.equal(await page.locator(".countdown-options").count(), 0);
        if (flexible) {
          const drawers = destination.locator(".r05-house button");
          assert.equal(await drawers.count(), 7);
          assert.match(await drawers.first().getAttribute("aria-label"), lang === "zh" ? /可開啟/ : /available/);
          if (packed) {
            assert.equal(await destination.locator("h1").innerText(), "Day 3");
            assert.match(await drawers.nth(2).getAttribute("aria-label"), lang === "zh" ? /可開啟/ : /available/);
            await page.waitForFunction(() => performance.getEntriesByType("resource")
              .some(entry => entry.name.endsWith("/house-countdown-closed.webp")));
          }
          assert.match(await drawers.nth(packed ? 3 : 1).getAttribute("aria-label"), lang === "zh" ? /未解鎖/ : /locked/);
        } else {
          assert.equal(await destination.locator(".r04-reminders button").count(), 2);
        }
      }
      await verifyDestination();
      await page.reload();
      await verifyDestination();
      assert.equal(confirmations, 1);
      assert.equal(selectionRequests, 0);
      await context.close();
    }
  }
  console.log("PASS automatic claim countdown, both modes and languages");
}

let browser;
try {
  const base = await serverOrigin();
  browser = await chromium.launch({ executablePath: process.env.UI_CHROMIUM_EXECUTABLE });
  await verifySentCalendar(browser, base);
  await verifyAutomaticCountdown(browser, base);
  await verifyPackedHouse(browser, base);
  for (const input of ["mouse", "touch"]) {
    const context = await browser.newContext({
      viewport: { width: 393, height: input === "mouse" ? 852 : 696 },
      isMobile: input === "touch",
      hasTouch: input === "touch",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await verifyPromo(page, base, input);
    await verifyDialogs(page, base, input);
    await context.close();
    console.log(`PASS ${input}: language, Google styling, sound, navigation, autofocus and focus restoration`);
  }
  for (const [width, height] of [[393, 852], [393, 696], [375, 667], [430, 932]]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await verifyClaimContracts(await context.newPage(), base);
    await context.close();
  }
} finally {
  await browser?.close();
  server.kill();
  if (!process.env.UI_SCREENSHOTS) await rm(scratch, { recursive: true, force: true });
}
