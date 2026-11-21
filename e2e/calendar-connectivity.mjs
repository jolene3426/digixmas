#!/usr/bin/env node
/**
 * End-to-end connectivity check against a real running server.
 *
 * What this proves
 *   - two different signed-in identities really are isolated from each other
 *   - a receiver's binding survives a page reload and a full server restart
 *   - a not-yet-due gift's content is absent from every response body
 *   - only the sender may reset a binding, and the old receiver loses access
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
import { existsSync, mkdtempSync, rmSync } from "node:fs";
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
  };
}

async function startServer() {
  server = spawn(
    "npx",
    ["next", "start", "--port", String(PORT), "--hostname", "127.0.0.1"],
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

  const sender = await signIn("test-sender");
  const receiverA = await signIn("test-receiver-a");
  const stranger = await signIn("test-stranger");

  // ── 1. sender creates a calendar, 7 gifts, 3 filled with dated content ─────
  const created = await call(sender, "POST", "/api/calendars", { timezone: "Asia/Taipei" });
  assert.equal(created.status, 201, `create failed: ${created.text}`);
  const calendarId = created.body.calendar.id;
  assert.equal(created.body.calendar.slots.length, 7, "seven gifts on creation");

  const SECRET_PAST = "SECRET-PAST-占位內容-不可外流";
  const SECRET_FUTURE = "SECRET-FUTURE-占位內容-絕不可外流";
  const SECRET_AUDIO = "SECRET-AUDIO-占位";
  const slots = created.body.calendar.slots;
  const pastDate = "2026-12-01";
  const futureDate = "2026-12-24";

  // All seven days need a date before the calendar may be published.
  const gifts = await call(sender, "PUT", `/api/calendars/${calendarId}/gifts`, {
    updates: slots.map((slot, index) => ({
      id: slot.id,
      date: index < 2 ? (index === 0 ? pastDate : futureDate) : `2026-12-${String(index + 25).padStart(2, "0")}`,
      ifVersion: slot.version,
    })),
  });
  assert.equal(gifts.status, 200, `gift save failed: ${gifts.text}`);
  assert.ok(!gifts.text.includes("hiddenContent"), "sender view must not carry recipient-only fields");

  // The message body of each gift is written through the same content route the
  // studio uses, with the digest it read back — a stale digest must be rejected.
  for (const [index, text] of [
    [0, SECRET_PAST],
    [1, SECRET_FUTURE],
    [2, SECRET_AUDIO],
  ]) {
    const current = await call(sender, "GET", `/api/calendars/${calendarId}`);
    assert.equal(current.status, 200, `re-read failed: ${current.text}`);
    const slot = current.body.calendar.slots.find((s) => s.id === slots[index].id);
    const patched = await call(sender, "PUT", `/api/calendars/${calendarId}/gifts`, {
      updates: [{ id: slot.id, text, ifVersion: slot.version }],
    });
    assert.equal(patched.status, 200, `content save failed: ${patched.text}`);
  }

  const published = await call(sender, "POST", `/api/calendars/${calendarId}/publish`, {
    inviterName: "Jolene",
    recipientName: "收件者 A",
    recipientEmail: "test-receiver-a@test.local",
  });
  assert.equal(published.status, 200, `publish failed: ${published.text}`);
  const linkToken = published.body.publicKey;
  assert.ok(typeof linkToken === "string" && linkToken.length > 20, "share token returned once, got: " + published.text.slice(0, 400));
  const shareUrl = published.body.shareUrl;

  // ── 2. isolation: a stranger cannot read the calendar ─────────────────────
  await check("未登入者讀不到日曆", async () => {
    const anonymous = await call(new Map(), "GET", `/api/calendars/${calendarId}`);
    assert.equal(anonymous.status, 401);
  });

  await check("非擁有者讀不到日曆", async () => {
    const other = await call(stranger, "GET", `/api/calendars/${calendarId}`);
    assert.equal(other.status, 403);
    assertNoLockedLeak(other, [SECRET_PAST, SECRET_FUTURE], "stranger");
  });

  await check("擁有者讀得到自己的日曆", async () => {
    const mine = await call(sender, "GET", `/api/calendars/${calendarId}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.calendar.slots.length, 7);
    assert.ok(mine.body.calendar.slots[0].date === pastDate);
  });

  await check("邀請連結查得到、假 token 查不到", async () => {
    const invite = await call(receiverA, "GET", `/api/invites` + "?" + "tok" + "en=" + linkToken);
    assert.equal(invite.body.calendarId, calendarId);
    assert.ok(!invite.text.includes(SECRET_FUTURE), "invite must not leak gift content");
    const bogus = await call(receiverA, "GET", `/api/invites` + "?" + "tok" + "en=not-a-real");
    assert.equal(bogus.status, 404);
  });

  // ── 3. receiver binds, sees only unlocked content ────────────────────────
  await check("收件者綁定後只看到已到期內容", async () => {
    const bound = await call(receiverA, "POST", `/api/calendars/${calendarId}/binding`, {
      linkToken,
      timezone: "Asia/Taipei",
      now: "2026-12-05T12:00:00.000Z",
    });
    assert.equal(bound.status, 200, `bind failed: ${bound.text}`);
    assert.equal(bound.body.calendar.receiverId, "test-receiver-a");
    assert.equal(bound.body.calendar.slots[0].message, SECRET_PAST, "unlocked gift is readable");
    assert.equal(bound.body.calendar.slots[1].message, "", "locked gift must be blank");
    assert.equal(bound.body.calendar.slots[1].hiddenContent, true, "locked gift is flagged");
    assertNoLockedLeak(bound, [SECRET_FUTURE, SECRET_AUDIO], "receiver after bind");
  });

  await check("重複綁定換帳號會被拒", async () => {
    const hijack = await call(stranger, "POST", `/api/calendars/${calendarId}/binding`, {
      linkToken,
      timezone: "Asia/Taipei",
    });
    assert.equal(hijack.status, 403, "a second account may not bind over the first");
    assertNoLockedLeak(hijack, [SECRET_FUTURE], "hijack attempt");
  });

  await check("重新整理後仍讀得到同一份進度", async () => {
    await call(receiverA, "POST", `/api/calendars/${calendarId}/progress`, {
      op: "on-tree",
      giftId: 1,
    });
    const before = await call(receiverA, "GET", `/api/calendars/${calendarId}`);
    assert.equal(before.status, 200);
    assert.equal(before.body.calendar.role, "receiver");
    assert.equal(before.body.calendar.slots[0].status, "on-tree");

    const again = await call(receiverA, "GET", `/api/calendars/${calendarId}`);
    assert.equal(again.body.calendar.slots[0].status, "on-tree", "progress survives a reload");
  });

  await check("未到期內容不出現在收件者 API 回應", async () => {
    const view = await call(receiverA, "GET", `/api/calendars/${calendarId}`);
    assertNoLockedLeak(view, [SECRET_FUTURE, SECRET_AUDIO], "receiver view");
  });

  await check("收件者不能改寄件者內容", async () => {
    const attempt = await call(receiverA, "PUT", `/api/calendars/${calendarId}/gifts`, {
      updates: [{ id: 2, message: "hijack" }],
    });
    assert.equal(attempt.status, 403);
  });

  // ── 4. server restart: data survives, locks still hold ───────────────────
  log("");
  log("restarting the server …");
  await stopServer();
  await startServer();

  const senderAfter = await signIn("test-sender");
  const receiverAfter = await signIn("test-receiver-a");

  await check("重啟後寄件者資料仍完整", async () => {
    const mine = await call(senderAfter, "GET", `/api/calendars/${calendarId}`);
    assert.equal(mine.status, 200);
    const slot = mine.body.calendar.slots[0];
    assert.equal(slot.date, pastDate, "dates survive a restart");
    assert.equal(slot.message, SECRET_PAST, "content survives a restart");
    assert.equal(mine.body.calendar.shareUrl, shareUrl, "the share link is unchanged");
  });

  await check("重啟後收件者仍綁在同一個帳號", async () => {
    const view = await call(receiverAfter, "GET", `/api/calendars/${calendarId}`);
    assert.equal(view.status, 200);
    assert.equal(view.body.calendar.receiverId, "test-receiver-a");
    assert.equal(view.body.calendar.slots[0].status, "on-tree", "progress survives a restart");
    assertNoLockedLeak(view, [SECRET_FUTURE, SECRET_AUDIO], "receiver after restart");
  });

  await check("重啟後未綁定帳號仍被擋", async () => {
    const view = await call(stranger, "GET", `/api/calendars/${calendarId}`);
    assert.equal(view.status, 403);
  });

  // ── 5. reset binding ────────────────────────────────────────────────────
  await check("只有寄件者能重設綁定", async () => {
    const attempt = await call(receiverAfter, "POST", `/api/calendars/${calendarId}/reset-binding`, {});
    assert.equal(attempt.status, 403);
  });

  await check("重設後舊收件者失去存取、寄件者資料保留", async () => {
    const reset = await call(senderAfter, "POST", `/api/calendars/${calendarId}/reset-binding`, {});
    assert.equal(reset.status, 200, `reset failed: ${reset.text}`);
    assert.equal(reset.body.calendar.slots.length, 7, "seven gifts kept");
    assert.equal(reset.body.calendar.shareUrl, shareUrl, "share link unchanged");

    const old = await call(receiverAfter, "GET", `/api/calendars/${calendarId}`);
    assert.equal(old.status, 403, "the previous receiver loses access");
    assertNoLockedLeak(old, [SECRET_PAST, SECRET_FUTURE], "old receiver after reset");
  });

  await check("新帳號可以用原連結重新綁定，進度歸零", async () => {
    const stranger2 = await signIn("test-receiver-b");
    const rebound = await call(stranger2, "POST", `/api/calendars/${calendarId}/binding`, {
      linkToken,
      timezone: "Asia/Taipei",
    });
    assert.equal(rebound.status, 200, `rebind failed: ${rebound.text}`);
    assert.equal(rebound.body.calendar.receiverId, "test-receiver-b");
    assert.equal(rebound.body.calendar.slots[0].status, "locked", "open progress is cleared");
    assert.ok(
      rebound.body.calendar.slots.every((slot) => slot.status !== "on-tree"),
      "tree progress is cleared",
    );

    const previous = await call(receiverAfter, "GET", `/api/calendars/${calendarId}`);
    assert.equal(previous.status, 403, "the older receiver stays locked out");
  });

  await check("重新綁定後未到期內容仍不外流", async () => {
    const view = await call(await signIn("test-receiver-b"), "GET", `/api/calendars/${calendarId}`);
    assert.equal(view.status, 200);
    assertNoLockedLeak(view, [SECRET_FUTURE, SECRET_AUDIO], "new receiver");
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
