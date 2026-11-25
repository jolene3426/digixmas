import assert from "node:assert/strict";
import { decide, resolveMode, sandboxAddress, preflight, SANDBOX_FROM, DEFAULT_FROM } from "../src/lib/mail-mode.ts";
import { renderMail } from "../src/lib/mail-templates.ts";
import { unsubscribeToken, verifyUnsubscribe } from "../src/lib/unsubscribe-token.ts";

const ok = (name) => console.log("  ✓", name);

// --- 模式解析 ---
assert.equal(resolveMode({}), "log", "未設定 → log");
assert.equal(resolveMode({ VERCEL_ENV: "production" }), "log", "production 未設 EMAIL_MODE → 仍是 log");
assert.equal(resolveMode({ EMAIL_MODE: "live" }), "log", "非 production 設 live → 降級 log");
assert.equal(resolveMode({ EMAIL_MODE: "live", VERCEL_ENV: "preview" }), "log", "preview 設 live → 降級 log");
assert.equal(resolveMode({ EMAIL_MODE: "live", VERCEL_ENV: "production" }), "live", "production + live → live");
assert.equal(resolveMode({ EMAIL_MODE: "sandbox", VERCEL_ENV: "production" }), "sandbox", "sandbox 不受環境影響");
assert.equal(resolveMode({ EMAIL_MODE: "LIVE " }), "log", "大小寫／空白不影響降級");
assert.equal(resolveMode({ EMAIL_MODE: "prod" }), "log", "亂填 → log");
ok("模式解析：log / sandbox / live 的升降級");

// --- 對外寄出 ---
assert.equal(decide("a@example.com", {}).external, false, "log 不對外寄");
assert.equal(decide("a@example.com", { EMAIL_MODE: "live" }).external, false, "非 production 就算 live 也不對外");
assert.equal(decide("a@example.com", { EMAIL_MODE: "live", VERCEL_ENV: "production" }).external, true, "production live 才對外");
ok("log 模式零外部請求");

// --- sandbox ---
const sbAllowed = decide("delivered+abc@resend.dev", { EMAIL_MODE: "sandbox" });
assert.equal(sbAllowed.mode, "sandbox");
assert.equal(sbAllowed.external, true);
assert.equal(sbAllowed.from, SANDBOX_FROM, "sandbox 的 from 固定 onboarding@resend.dev");
for (const addr of ["bounced@resend.dev", "complained@resend.dev", "suppressed@resend.dev"]) {
  assert.equal(decide(addr, { EMAIL_MODE: "sandbox" }).external, true, `${addr} 可用`);
}
const sbBlocked = decide("real.person@gmail.com", { EMAIL_MODE: "sandbox" });
assert.equal(sbBlocked.external, false, "sandbox 拒絕真實地址");
assert.ok("blocked" in sbBlocked && sbBlocked.blocked.includes("real.person@gmail.com"), "說出被拒的地址");
assert.equal(sandboxAddress("abc-123"), "delivered+abc-123@resend.dev", "sandbox 改寫地址");
ok("sandbox 只寄 resend.dev 測試信箱");

// --- allowlist ---
const live = { EMAIL_MODE: "live", VERCEL_ENV: "production" };
assert.equal(decide("a@example.com", { ...live, EMAIL_ALLOWLIST: "a@example.com" }).external, true, "清單內可寄");
const notListed = decide("b@example.com", { ...live, EMAIL_ALLOWLIST: "a@example.com" });
assert.equal(notListed.external, false, "清單外拒絕");
assert.ok("blocked" in notListed);
assert.equal(decide("A@Example.com", { ...live, EMAIL_ALLOWLIST: "a@example.com,b@example.com" }).external, true, "大小寫不影響比對");
assert.equal(decide("a@example.com", { ...live, EMAIL_ALLOWLIST: "" }).external, true, "空清單視同未設定");
ok("EMAIL_ALLOWLIST 限制 live 收件人");

// --- 預檢不洩漏金鑰 ---
// 金鑰假值故意拆開組，避免 repo 掃描誤報
const FAKE_KEY = ["re", "_SUPERSECRETVALUE"].join("");
const FAKE_SECRET = ["s3c", "r3t"].join("");
const out = preflight({ EMAIL_MODE: "live", VERCEL_ENV: "preview", RESEND_API_KEY: FAKE_KEY, AUTH_SECRET: FAKE_SECRET, CRON_SECRET: FAKE_SECRET });
assert.ok(!out.includes(FAKE_KEY) && !out.includes(FAKE_SECRET), "預檢輸出不含任何值");
assert.ok(out.includes("RESEND_API_KEY 名稱：有"), "只回報名稱存在");
assert.ok(out.includes("會不會對外寄出：不會"), "預檢如實說會不會寄");
ok("預檢只回報名稱存在，不打印金鑰");

// --- 樣板 ---
const ctx = {
  giftLink: "https://digi-xmas.com/gift/abcdefghijkm?from=email",
  unsubscribeUrl: "https://digi-xmas.com/api/unsubscribe?code=abcdefghijkm&token=deadbeef",
};
// 寄件人信沒有取消訂閱連結（不給就不渲染）
const senderCtx = { giftLink: ctx.giftLink };
const senderDone = renderMail({ kind: "sender_done", audience: "sender", to: "s@example.com" }, "zh", senderCtx);
assert.equal(senderDone.subject, "你的七日禮物做好了");
assert.ok(senderDone.html.includes("privacy@digi-xmas.com"), "每封底部都有客服信箱");
assert.ok(senderDone.html.includes("?from=email"), "連結帶 ?from=email");
assert.ok(!senderDone.html.includes("/unsubscribe?"), "寄件人信沒有取消訂閱");
const dayOpen = renderMail({ kind: "day_open", audience: "recipient", day: 1, to: "r@example.com" }, "zh", ctx);
assert.ok(dayOpen.html.includes("/api/unsubscribe?code="), "收件人信有取消訂閱連結，且走 /api/unsubscribe");
assert.ok(!dayOpen.html.includes('href="https://digi-xmas.com/unsubscribe?'), "不是舊的裸 /unsubscribe 路徑");
assert.ok(!dayOpen.text.includes("@example.com"), "取消訂閱網址不含 email");
const en = renderMail({ kind: "final_day", audience: "recipient", day: 7, to: "r@example.com" }, "en", ctx);
assert.equal(en.subject, "Merry Christmas — your last gift");
ok("五封信樣板：中英、?from=email、底部客服信箱、取消訂閱");

// --- 取消訂閱 token ---
process.env.AUTH_SECRET = "test-secret-for-tests";
const t = unsubscribeToken("abcdefghijkm");
assert.equal(verifyUnsubscribe("abcdefghijkm", t), true, "正確 token 通過");
assert.equal(verifyUnsubscribe("abcdefghijkm", t.slice(0, -1) + "x"), false, "篡改 token 失敗");
assert.equal(verifyUnsubscribe("zzzzzzzzzzzz", t), false, "換 gift_code 失敗");
assert.ok(!t.includes("example.com"), "token 不含 email");
ok("取消訂閱 token 簽章");

console.log("\n隔離與文案規則全部通過");
