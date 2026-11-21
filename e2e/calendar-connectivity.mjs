#!/usr/bin/env node
/**
 * End-to-end connectivity check against a real running server.
 *
 * What this proves
 *   - two different signed-in identities really are isolated from each other
 *   - a receiver's binding survives a page reload and a full server restart
 *   - a not-yet-due gift's content is absent from every response body
 *   - the first non-sender is permanently bound and future content stays hidden
 *
 * What it does NOT prove
 *   - that Google OAuth works (it is bypassed by a test-only provider)
 *   - that the deployed environment is isolated (see the check at the top)
 *   - anything about email scheduling, reminders or recording
 *
 * Isolation guard: refuses to run unless CALENDAR_TEST_AUTH is set and the database
 * lives under a temp dir and DATABASE_URL is unset.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const FLAG = String(1);
const PORT = Number(process.env.E2E_PORT ?? 4311);
const BASE = `http://127.0.0.1:${PORT}`;
const appDir = process.argv[2] ?? process.cwd();
const runDir = mkdtempSync(join(tmpdir(), "digixmas-e2e-"));
const dbPath = join(runDir, "e2e.sqlite");
const mediaDir = join(runDir, "media");

let server = null;
let failures = 0;

function log(message) {
  process.stdout.write(`${message}\n`);
}

function assertIsolatedEnv() {
  assert.equal(process.env.CALENDAR_TEST_AUTH, FLAG, "CALENDAR_TEST_AUTH must be set to 1");
  assert.equal(process.env.DATABASE_URL ?? "", "", "DATABASE_URL must be unset — this test is local only");
  assert.equal(process.env.NODE_ENV, "production", "run the built server (NODE_ENV=production)");
  assert.ok(dbPath.startsWith(tmpdir()), "database must live in a temp dir");
  assert.ok(!dbPath.includes("/Library/Mobile Documents/"), "database must not be in iCloud");
}

function serverEnv() {
  return {
    ...process.env,
    NODE_ENV: "production",
    CALENDAR_DB_PATH: dbPath,
    CALENDAR_MEDIA_DIR: mediaDir,
    CALENDAR_TEST_AUTH: FLAG,
    AUTH_TRUST_HOST: FLAG,
    DATABASE_URL: "",
    CALENDAR_TEST_NOW: "2026-12-20T04:00:00.000Z",
  };
}

async function startServer() {
  server = spawn(
    process.execPath,
    [join(appDir, "node_modules/next/dist/bin/next"), "start", "--port", String(PORT), "--hostname", "127.0.0.1"],
    { cwd: appDir, env: serverEnv(), stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.on("data", () => {});
  server.stderr.on("data", (chunk) => process.stderr.write(chunk));

  for (let attempt = 0; attempt < 120; attempt += 1) {
    await sleep(250);
    try {
      const response = await fetch(`${BASE}/api/calendars`);
      if (response.status > 0) return;
    } catch {
      // not listening yet
    }
  }
  throw new Error("server did not become ready");
}

async function stopServer() {
  if (!server) return;
  server.kill("SIGTERM");
  await new Promise((resolve) => {
    server.once("exit", resolve);
    setTimeout(() => {
      server.kill("SIGKILL");
      resolve();
    }, 8000);
  });
  server = null;
}

/** Signs in through the test-only provider and returns a cookie jar. */
async function signIn(userId) {
  const jar = new Map();

  const csrfResponse = await fetch(`${BASE}/api/auth/csrf`);
  const csrf = await csrfResponse.json();
  for (const cookie of csrfResponse.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    const index = pair.indexOf("=");
    jar.set(pair.slice(0, index), pair.slice(index + 1));
  }

  const body = new URLSearchParams({
    userId,
    csrfToken: csrf.csrfToken,
    callbackUrl: `${BASE}/studio`,
    json: "true",
  });
  const response = await fetch(`${BASE}/api/auth/callback/test-user`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: cookieHeader(jar),
    },
    body,
    redirect: "manual",
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(";");
    const index = pair.indexOf("=");
    jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  assert.ok(response.status >= 200 && response.status < 400, `sign-in failed: ${response.status}`);

  const session = await call(jar, "GET", "/api/auth/session");
  assert.equal(session.body?.user?.id, userId, "session should identify the signed-in user");
  return jar;
}

function cookieHeader(jar) {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function call(jar, method, path, payload) {
  const headers = { cookie: cookieHeader(jar) };
  let body;
  if (payload !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(payload);
  }
  const response = await fetch(`${BASE}${path}`, { method, headers, body, redirect: "manual" });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: response.status, body: parsed, text };
}

/** Fails the run if a locked gift's secrets appear anywhere in a payload. */
function assertNoLockedLeak(result, secrets, label) {
  for (const secret of secrets) {
    assert.ok(
      !result.text.includes(secret),
      `${label}: leaked locked content "${secret}" (status ${result.status})`,
    );
  }
}

function check(name, fn) {
  return (async () => {
    try {
      await fn();
      log(`  ok   ${name}`);
    } catch (error) {
      failures += 1;
      log(`  FAIL ${name}\n       ${error.message}`);
    }
  })();
}

async function main() {
  assertIsolatedEnv();
  log(`work tree: ${appDir}`);
  log(`database:  ${dbPath}`);
  log(`media:     ${mediaDir}`);
  log("");

  await startServer();
  log(`server up on ${BASE}`);
  log("");
  const loginTestPage = await fetch(`${BASE}/login-test`);
  assert.equal(loginTestPage.status, 200);
  assert.match(await loginTestPage.text(), /隔離的本機假帳號/);

  const sender = await signIn("test-sender");
  const receiverA = await signIn("test-receiver-a");
  const stranger = await signIn("test-stranger");

  await check("名字只寫入目前帳號並能回訪讀回", async () => {
    assert.equal((await call(new Map(), "GET", "/api/profile")).status, 401);
    assert.equal((await call(sender, "POST", "/api/profile", { name: "測試寄件人" })).body.name, "測試寄件人");
    assert.equal((await call(sender, "POST", "/api/profile", { name: "不應覆蓋" })).body.name, "測試寄件人");
    assert.equal((await call(receiverA, "GET", "/api/profile")).body.name, null);
    assert.equal((await call(receiverA, "POST", "/api/profile", { name: "測試收件人" })).body.name, "測試收件人");
    assert.equal((await call(stranger, "GET", "/api/profile")).body.name, null);
  });

  const created = await call(sender, "POST", "/api/calendars", { timezone: "Asia/Taipei" });
  assert.equal(created.status, 201, `create failed: ${created.text}`);
  const calendarId = created.body.calendar.id;
  const slots = created.body.calendar.slots;
  assert.equal(slots.length, 7);
  const SECRET_OPEN = "TEST-OPEN-CONTENT";
  const SECRET_FUTURE = "TEST-LOCKED-CONTENT";
  async function upload(kind, mime, bytes) {
    const form = new FormData();
    form.set("calendarId", calendarId);
    form.set("kind", kind);
    form.set("file", new Blob([bytes], { type: mime }), "sample");
    const response = await fetch(`${BASE}/api/media`, { method: "POST", headers: { cookie: cookieHeader(sender) }, body: form });
    return { status: response.status, body: await response.json() };
  }
  const uploaded = await upload("photo", "image/png", new Uint8Array([137, 80, 78, 71]));
  assert.equal(uploaded.status, 200);
  const mediaId = uploaded.body.mediaId;
  const uploadedAudio = await upload("audio", "audio/webm", new Uint8Array([26, 69, 223, 163]));
  assert.equal(uploadedAudio.status, 200);
  const audioId = uploadedAudio.body.mediaId;
  assert.equal((await upload("audio", "audio/webm", new Uint8Array(1024 * 1024 + 1))).status, 413);
  assert.equal((await upload("audio", "image/png", new Uint8Array([1]))).status, 415);
  const saved = await call(sender, "PUT", `/api/calendars/${calendarId}/gifts`, {
    updates: slots.map((slot, index) => ({ id: slot.id, label: index === 2 ? SECRET_FUTURE : `Gift ${index + 1}`, date: `2026-12-${19 + index}`, ifVersion: slot.version, content: { version: slot.version, content: { kind: index === 0 ? "letter" : index === 1 ? "bear" : index === 2 ? "photo" : "snow", title: "", note: index === 0 ? "before edit" : index === 2 ? SECRET_FUTURE : `sample-${index}`, signature: "Test sender", caption: "Sample photo", frame: 1, dough: "原味", image: index === 2 ? mediaId : "", audio: index === 1 ? audioId : "", theme: "" } } })),
  });
  assert.equal(saved.status, 200, `gift save failed: ${saved.text}`);
  const textEdit = await call(sender, "PUT", `/api/calendars/${calendarId}/gifts`, { updates: [{ id: slots[0].id, text: SECRET_OPEN, ifVersion: saved.body.calendar.slots[0].version }] });
  assert.equal(textEdit.status, 200, `text edit failed: ${textEdit.text}`);
  const published = await call(sender, "POST", `/api/calendars/${calendarId}/publish`, { recipientName: "測試收件人" });
  assert.equal(published.status, 200, `publish failed: ${published.text}`);
  const linkToken = published.body.publicKey;
  assert.ok(typeof linkToken === "string" && linkToken.length > 20);
  const shareUrl = published.body.shareUrl;

  await check("分享連結解析需要登入且不洩漏內容", async () => {
    assert.equal((await call(new Map(), "POST", "/api/invites", { linkToken, timezone: "Asia/Taipei" })).status, 401);
    const invite = await call(receiverA, "POST", "/api/invites", { linkToken, timezone: "Asia/Taipei" });
    assert.equal(invite.status, 200);
    assert.equal(invite.body.calendarId, calendarId);
    assertNoLockedLeak(invite, [SECRET_OPEN, SECRET_FUTURE, mediaId], "invite");
    assert.equal((await call(receiverA, "POST", "/api/invites", { linkToken: "wrong", timezone: "Asia/Taipei" })).status, 404);
  });

  await check("寄件人預覽不綁定、原連結可回讀", async () => {
    const preview = await call(sender, "POST", `/api/calendars/${calendarId}/binding`, { linkToken, timezone: "Asia/Taipei" });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.role, "sender-preview");
    assert.equal(preview.body.calendar.receiverId, null);
    assert.equal(preview.body.calendar.shareKey, linkToken);
  });
  await check("未登入及其他帳號無法讀取", async () => {
    assert.equal((await call(new Map(), "GET", `/api/calendars/${calendarId}`)).status, 401);
    assert.equal((await call(stranger, "GET", `/api/calendars/${calendarId}`)).status, 403);
  });
  await check("首位收件人綁定且未到期內容不洩漏", async () => {
    const bound = await call(receiverA, "POST", `/api/calendars/${calendarId}/binding`, { linkToken, timezone: "Asia/Taipei", now: "2035-12-25" });
    assert.equal(bound.status, 200, bound.text);
    assert.equal(bound.body.role, "receiver");
    assert.equal(bound.body.calendar.recipientName, "測試收件人");
    assert.equal(bound.body.calendar.slots[0].content.note, SECRET_OPEN);
    assert.equal(bound.body.calendar.slots[2].content, null);
    assertNoLockedLeak(bound, [SECRET_FUTURE, mediaId], "receiver");
    const lockedMedia = await call(receiverA, "GET", `/api/media/${mediaId}?role=receiver&timeZone=Asia%2FTaipei`);
    assert.equal(lockedMedia.status, 404);
    const otherMedia = await call(stranger, "GET", `/api/media/${mediaId}?role=receiver&timeZone=Asia%2FTaipei`);
    assert.equal(otherMedia.status, 404);
    assertNoLockedLeak(otherMedia, [SECRET_OPEN, SECRET_FUTURE, "test-receiver-a"], "other account media");
    const senderMedia = await fetch(`${BASE}/api/media/${mediaId}?role=sender`, { headers: { cookie: cookieHeader(sender) } });
    assert.equal(senderMedia.status, 200);
    const other = await call(stranger, "POST", `/api/calendars/${calendarId}/binding`, { linkToken, timezone: "Asia/Taipei" });
    assert.equal(other.status, 404);
    assert.equal(other.body.error, "not-bound");
    assertNoLockedLeak(other, [SECRET_OPEN, SECRET_FUTURE, mediaId], "other account");
    const claimedInvite = await call(stranger, "POST", "/api/invites", { linkToken, timezone: "Asia/Taipei" });
    assert.equal(claimedInvite.status, 409);
    assert.deepEqual(claimedInvite.body, { error: "not-bound" });
    const invalidLink = await call(stranger, "POST", `/api/calendars/${calendarId}/binding`, { linkToken: "wrong", timezone: "Asia/Taipei" });
    assert.equal(invalidLink.body.error, "not-found");
    const receiverDashboard = await call(receiverA, "GET", "/api/dashboard?timezone=Asia%2FTaipei");
    assert.equal(receiverDashboard.status, 200);
    assert.equal(receiverDashboard.body.received[0].id, calendarId);
    assert.equal(receiverDashboard.body.received[0].todayUnopened, true);
    assertNoLockedLeak(receiverDashboard, [SECRET_OPEN, SECRET_FUTURE, mediaId, linkToken], "recipient dashboard");
    const outsiderDashboard = await call(stranger, "GET", "/api/dashboard?timezone=Asia%2FTaipei");
    assert.deepEqual(outsiderDashboard.body.received, []);
    const consentPath = `/api/calendars/${calendarId}/reminder-consent`;
    assert.equal((await call(receiverA, "GET", `${consentPath}?timezone=Asia%2FTaipei`)).body.consent, false);
    assert.equal((await call(receiverA, "PUT", consentPath, { consent: true, timezone: "Asia/Taipei" })).body.consent, true);
    assert.equal((await call(stranger, "PUT", consentPath, { consent: false, timezone: "Asia/Taipei" })).status, 404);
    assert.equal((await call(receiverA, "PUT", consentPath, { consent: false, timezone: "Asia/Taipei" })).body.consent, false);
    assert.equal((await call(receiverA, "PUT", consentPath, { consent: true, timezone: "Asia/Taipei" })).body.consent, true);
  });
  await check("開啟與掛樹分別記錄，重新整理可讀回", async () => {
    const earlyHang = await call(receiverA, "POST", `/api/calendars/${calendarId}/progress`, { giftId: 1, hanging: true, timeZone: "Asia/Taipei" });
    assert.equal(earlyHang.status, 409);
    const opened = await call(receiverA, "POST", `/api/calendars/${calendarId}/progress`, { giftId: 1, opened: true, timeZone: "Asia/Taipei" });
    assert.equal(opened.status, 200, opened.text);
    assert.equal(opened.body.calendar.slots[0].progress.hangingAt, null);
    const hung = await call(receiverA, "POST", `/api/calendars/${calendarId}/progress`, { giftId: 1, hanging: true, timeZone: "Asia/Taipei" });
    assert.equal(hung.status, 200, hung.text);
    const refreshed = await call(receiverA, "GET", `/api/calendars/${calendarId}/binding?timezone=Asia%2FTaipei`);
    assert.equal(refreshed.status, 200);
    assert.ok(refreshed.body.calendar.slots[0].progress.openedAt);
    assert.ok(refreshed.body.calendar.slots[0].progress.hangingAt);
    const dashboard = await call(receiverA, "GET", "/api/dashboard?timezone=Asia%2FTaipei");
    // The opened gift was Dec 19; the Dec 20 gift is still unopened.
    assert.equal(dashboard.body.received[0].todayUnopened, true);
    assertNoLockedLeak(refreshed, [SECRET_FUTURE], "receiver refresh");
  });
  await check("鎖定後不能更改及不能重設綁定", async () => {
    const edit = await call(sender, "PUT", `/api/calendars/${calendarId}/gifts`, { updates: [{ id: 1, text: "changed" }] });
    assert.equal(edit.status, 403);
    assert.equal((await call(sender, "POST", `/api/calendars/${calendarId}/reset-binding`, {})).status, 404);
  });

  log("\nrestarting the server …");
  await stopServer();
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const counts = { calendars: db.prepare("SELECT count(*) AS n FROM calendars").get().n, gifts: db.prepare("SELECT count(*) AS n FROM gifts").get().n, progress: db.prepare("SELECT count(*) AS n FROM progress").get().n };
  db.close();
  assert.deepEqual(counts, { calendars: 1, gifts: 7, progress: 1 });
  log(`  isolated database: ${statSync(dbPath).size} bytes; 1 calendar, 7 gifts, 1 progress row`);
  await startServer();
  const senderAfter = await signIn("test-sender");
  const receiverAfter = await signIn("test-receiver-a");
  await check("重啟後寄件人內容及原分享連結仍可讀", async () => {
    assert.equal((await call(senderAfter, "GET", "/api/profile")).body.name, "測試寄件人");
    const mine = await call(senderAfter, "GET", `/api/calendars/${calendarId}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.calendar.slots[0].content.note, SECRET_OPEN);
    assert.equal(mine.body.calendar.slots[0].content.kind, "letter");
    assert.equal(mine.body.calendar.slots[0].content.signature, "Test sender");
    assert.equal(mine.body.calendar.slots[2].content.caption, "Sample photo");
    assert.equal(mine.body.calendar.slots[2].content.frame, 1);
    assert.equal(mine.body.calendar.shareKey, linkToken);
    for (const [id, expected] of [[mediaId, [137, 80, 78, 71]], [audioId, [26, 69, 223, 163]]]) {
      const response = await fetch(`${BASE}/api/media/${id}?role=sender`, { headers: { cookie: cookieHeader(senderAfter) } });
      assert.equal(response.status, 200);
      assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], expected);
    }
    const again = await call(senderAfter, "POST", `/api/calendars/${calendarId}/publish`, {});
    assert.equal(again.body.shareUrl, shareUrl);
  });
  await check("重啟後收件人和進度保留，其他帳號仍遭拒", async () => {
    assert.equal((await call(receiverAfter, "GET", `/api/calendars/${calendarId}/reminder-consent?timezone=Asia%2FTaipei`)).body.consent, true);
    const view = await call(receiverAfter, "GET", `/api/calendars/${calendarId}/binding?timezone=Asia%2FTaipei`);
    assert.equal(view.status, 200, view.text);
    assert.ok(view.body.calendar.slots[0].progress.openedAt);
    assert.ok(view.body.calendar.slots[0].progress.hangingAt);
    assertNoLockedLeak(view, [SECRET_FUTURE, mediaId], "receiver after restart");
    assert.equal((await call(receiverAfter, "GET", `/api/media/${mediaId}?role=receiver&timeZone=Asia%2FTaipei`)).status, 404);
    const other = await call(stranger, "POST", `/api/calendars/${calendarId}/binding`, { linkToken, timezone: "Asia/Taipei" });
    assert.equal(other.status, 404);
  });

  await stopServer();
}

main()
  .then(async () => {
    if (server) await stopServer();
    rmSync(runDir, { recursive: true, force: true });
    log("");
    log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
    process.exit(failures === 0 ? 0 : 1);
  })
  .catch(async (error) => {
    if (server) await stopServer();
    if (existsSync(runDir)) rmSync(runDir, { recursive: true, force: true });
    process.stderr.write(`\nE2E harness error: ${error.stack ?? error.message}\n`);
    process.exit(2);
  });
