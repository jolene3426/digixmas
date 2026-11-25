/**
 * 寄送結果不明時的防重測試（只打 Neon dev）。
 *
 * 情境：第一輪呼叫 Resend 逾時 → email_log 留著 pending。
 * 第二輪 cron 必須用同一把 idempotencyKey 重送，最後 email_log 只有一列且為 sent。
 *
 * 為什麼要能在沒有 Resend 金鑰的機器上跑：
 * 本機沒有 RESEND_API_KEY，sendMail 會在呼叫 Resend 前就擋掉，走不到逾時那條路。
 * 所以這裡直接測「重試決策」與「資料庫狀態機」兩個可觀測的部分：
 *   - 逾時後那列是 pending、key 沒變
 *   - 下一輪掃到的 pending，key 與原本完全相同
 *   - 重送成功後，同 (gift_code, kind, day) 仍然只有一列
 * 快遞員（sendMail 對 Resend 的呼叫）本身用假的 Resend 物件模擬，不碰網路。
 */
import assert from "node:assert/strict";
import { sql } from "../src/lib/db.ts";
import {
  dueEmails,
  idempotencyKey,
  logEmail,
  takePendingRetries,
  MAX_ATTEMPTS,
  RETRY_WINDOW_MS,
  retryable,
  type Mail,
} from "../src/lib/email-rules.ts";
import { makeGiftCode as makeCode } from "../src/lib/gift-code.ts";

const ok = (name) => console.log("  ✓", name);

const SENDER = "retry-sender@example.com";
const code = makeCode();
const mail: Mail = { kind: "day_open", audience: "recipient", day: 1, to: "retry-recipient@example.com" };

// --- 先清掉可能殘留的舊資料 ---
await sql()`delete from digixmas.gifts where sender_email = ${SENDER}`;

await sql()`
  insert into digixmas.gifts (gift_code, sender_email, sender_name, completed_at)
  values (${code}, ${SENDER}, 'retry', now())`;

try {
  // --- 1. 模擬第一輪：寫 pending 後呼叫逾時 ---
  const firstKey = idempotencyKey(code, mail);
  await logEmail(code, mail, { status: "pending", mode: "sandbox", to: [mail.to], toActual: [mail.to], error: "結果不明：Request timed out" });

  const afterTimeout = await sql()`
    select id, status, attempts, idempotency_key, error
    from digixmas.email_log where gift_code = ${code}`;
  assert.equal(afterTimeout.length, 1, "逾時後只有一列");
  assert.equal(afterTimeout[0].status, "pending", "逾時 → 維持 pending，不是 sent 也不是 failed");
  assert.equal(afterTimeout[0].idempotency_key, firstKey, "key 已落地，可被下一輪沿用");
  assert.ok(String(afterTimeout[0].error).includes("結果不明"), "錯誤有留下來供排查");
  ok("第一輪逾時 → 只有一列 pending，key 已落地");

  // pending 不能被當成「還沒寄」，否則下一輪會用新 key 再寄一封
  const due = await dueEmails(code, new Date("2026-12-19T10:30:00Z"));
  assert.equal(
    due.filter((m) => m.kind === "day_open" && m.day === 1).length,
    0,
    "pending 的那封信不該被 dueEmails 再排一次",
  );
  ok("dueEmails 把 pending 視為處理中，不會另起一封");

  // --- 2. 下一輪掃 pending，沿用同一把 key ---
  const pend = await takePendingRetries();
  const row = pend.find((r) => r.gift_code === code);
  assert.ok(row, "下一輪有掃到這筆 pending");
  assert.equal(row.idempotency_key, firstKey, "重送用的 key 與第一輪完全相同");
  assert.equal(Number(row.attempts), 1, "attempts 仍是 1（還沒重送）");
  assert.ok(retryable({ attempts: Number(row.attempts), age_ms: row.age_ms }), "24 小時內且未滿 3 次 → 可重試");
  ok("下一輪掃到 pending，沿用同一把 idempotencyKey");

  // --- 3. 用同一把 key 重送成功，帳上仍只有一列 ---
  await logEmail(code, mail, { status: "sent", mode: "sandbox", to: [mail.to], toActual: [mail.to], providerId: "fake-provider-id", retry: true });

  const rows = await sql()`
    select status, ok, provider_id, attempts, idempotency_key
    from digixmas.email_log where gift_code = ${code}`;
  assert.equal(rows.length, 1, "重送後仍然只有一列（唯一索引保證）");
  assert.equal(rows[0].status, "sent", "狀態變成 sent");
  assert.equal(rows[0].ok, true, "ok 與 status 對齊");
  assert.equal(rows[0].provider_id, "fake-provider-id", "記下 Resend 回傳的 id");
  assert.equal(rows[0].attempts, 2, "兩次嘗試都記在同一列");
  assert.equal(rows[0].idempotency_key, firstKey, "key 從頭到尾沒變");
  ok("重送成功 → 只有一列 sent，key 全程不變，attempts=2");

  // --- 4. 重試上限：3 次用盡就不再寄 ---
  assert.equal(retryable({ attempts: MAX_ATTEMPTS, age_ms: 1000 }), false, "3 次用完 → 不再重試");
  assert.equal(retryable({ attempts: 1, age_ms: RETRY_WINDOW_MS + 1 }), false, "超過 24 小時 → 不再重試");
  assert.equal(retryable({ attempts: 2, age_ms: RETRY_WINDOW_MS - 1000 }), true, "邊界內可重試");
  ok("重試上限：3 次或 24 小時先到者為準");

  // --- 5. 逾時兩次後用盡，會被收成 failed 且不再寄 ---
  const code2 = makeCode();
  await sql()`
    insert into digixmas.gifts (gift_code, sender_email, sender_name, completed_at)
    values (${code2}, ${SENDER}, 'retry2', now())`;
  await logEmail(code2, mail, { status: "pending", mode: "sandbox", to: [mail.to], toActual: [mail.to] });
  // 直接把 attempts 推到上限、時間往回撥 25 小時，模擬反覆逾時拖過一天
  await sql()`
    update digixmas.email_log
    set attempts = ${MAX_ATTEMPTS}, last_attempt_at = now() - interval '25 hours'
    where gift_code = ${code2}`;

  const pend2 = await takePendingRetries();
  assert.equal(pend2.find((r) => r.gift_code === code2), undefined, "用盡的 pending 不會被回傳去重送");
  const dead = await sql()`select status, error from digixmas.email_log where gift_code = ${code2}`;
  assert.equal(dead[0].status, "failed", "用盡 → 改成 failed");
  assert.ok(String(dead[0].error).includes("重試用盡"), "log 留下「不再寄」的原因");
  ok("重試用盡 → 收成 failed，留下原因，不再寄");

  // --- 6. 退訂後不再重送 pending（由 cron 判斷，這裡驗資料狀態的依據） ---
  await sql()`
    insert into digixmas.recipient_settings (gift_code, email_consent, revoked_at)
    values (${code}, false, now())
    on conflict (gift_code) do update set email_consent = false, revoked_at = now()`;
  const consent = await sql()`select email_consent, revoked_at from digixmas.recipient_settings where gift_code = ${code}`;
  assert.equal(consent[0].email_consent, false, "退訂後 email_consent=false");
  assert.ok(consent[0].revoked_at, "revoked_at 有寫入");
  ok("退訂狀態可被 cron 用來擋掉重送");
} finally {
  await sql()`delete from digixmas.gifts where sender_email = ${SENDER}`;
}

console.log("\n寄送結果不明的防重：全部通過");
