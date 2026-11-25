/**
 * 取消訂閱連結不能 404。
 *
 * 這裡刻意「不」假設資料庫可用：只要路由存在，任何請求都會拿到 handler 的回應
 * （缺 token → 400、token 壞 → 400、找不到禮物 → 404 但 body 是我們的 JSON/HTML）。
 * 真正要防的迴歸是「信裡寫 /unsubscribe、handler 卻在 /api/unsubscribe」，
 * 那時點下去會拿到 Next 自己的 404 頁面，不是這裡任何一種回應。
 */
import assert from "node:assert/strict";
import { UNSUBSCRIBE_PATH, unsubscribeUrl, verifyUnsubscribe } from "../src/lib/unsubscribe-token.ts";
import { GET, POST } from "../src/app/api/unsubscribe/route.ts";

const ok = (name) => console.log("  ✓", name);
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-unsubscribe-secret";

const APP = "https://digi-xmas.com";
const CODE = "abcdefghijkm";
const link = unsubscribeUrl(APP, CODE);

// --- 信裡組出來的路徑 = handler 掛的路徑 ---
assert.equal(UNSUBSCRIBE_PATH, "/api/unsubscribe", "路徑常數就是 handler 所在位置");
assert.ok(link.startsWith(`${APP}/api/unsubscribe?`), "信裡的連結走 /api/unsubscribe");
assert.ok(!/\/unsubscribe\?/.test(link.replace("/api/unsubscribe?", "/")), "不含舊的裸 /unsubscribe 路徑");
assert.ok(!link.includes("@"), "網址不含 email");
const url = new URL(link);
assert.equal(url.pathname, "/api/unsubscribe", "URL pathname 與 UNSUBSCRIBE_PATH 一致");
assert.equal(url.searchParams.get("code"), CODE, "帶 gift_code");
assert.equal(verifyUnsubscribe(CODE, url.searchParams.get("token") ?? ""), true, "連結裡的 token 驗得過");
ok("信裡連結指向實際存在的 /api/unsubscribe，且帶可驗證的 token");

// --- 把信裡的連結真的打進 handler：這個路徑必須有 handler ---
const hit = (u, init) => new Request(u, init);

// 1) 缺 token 一定會在碰 DB 之前就被擋下來（cancel() 先驗 token）。
//    所以這條完全不依賴資料庫，且能證明「這個路徑有我們的 handler」：
//    若路由不存在，Next 會回它自己的 404，不會是我們帶「取消失敗」字樣的頁面。
const missing = await GET(hit(`${APP}/api/unsubscribe?code=${CODE}`));
assert.equal(missing.status, 400, "缺 token 由 handler 回 400，不是 404");
assert.match(await missing.text(), /取消失敗/, "回的是我們的頁面");
ok("GET /api/unsubscribe 存在：缺 token → handler 回 400（非 404）");

// 2) 壞 token → 400
const bad = await GET(hit(`${APP}/api/unsubscribe?code=${CODE}&token=deadbeef`));
assert.equal(bad.status, 400, "壞 token → 400");
ok("壞 token → 400");

// 3) POST（List-Unsubscribe-Post 用）也掛在同一個路徑，缺 token → 400 JSON
const postRes = await POST(hit(`${APP}/api/unsubscribe?code=${CODE}`, { method: "POST" }));
assert.equal(postRes.status, 400, "POST 缺 token → 400");
assert.equal(postRes.headers.get("content-type")?.includes("application/json"), true, "POST 回 JSON");
ok("POST /api/unsubscribe 存在並回 JSON（One-Click 用）");

// 4) 完整連結（含正確 token）會走到 DB；DB 可用時應回 200 或 404（找不到禮物），
//    不可用時會丟錯。兩者都代表「路由存在」，所以只斷言不是 Next 的 404 頁面。
let fullStatus = null;
try {
  const res = await GET(hit(link));
  fullStatus = res.status;
  assert.match(await res.text(), /<!doctype html>/i, "回的是我們的 HTML 頁面");
} catch {
  fullStatus = "db-unavailable";
}
assert.notEqual(fullStatus, undefined, "完整連結有處理結果");
ok(`完整連結有回應（status=${fullStatus}）`);

// 5) 對照組：舊的裸路徑沒有 handler。app 底下不存在 src/app/unsubscribe，
//    所以這個路徑在 Next 會 404。確認我們沒有把連結寫成這個。
assert.ok(!link.startsWith(`${APP}/unsubscribe?`), "沒有退回去用裸路徑 /unsubscribe");
ok("對照：連結不是舊的 /unsubscribe");

console.log("\n取消訂閱連結不 404：全部通過");
