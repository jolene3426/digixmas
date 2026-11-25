/**
 * 寄信預檢。只回答「現在會不會對外寄出」與「變數名稱存不存在」，不讀也不印任何值。
 *
 * 執行（本機）：
 *   node --env-file=.env.local --experimental-strip-types --import ./db/ts-resolve.mjs db/mail-preflight.ts
 *
 * 不帶 --env-file 也可以跑，只是所有名稱都會顯示「沒有」，模式為 log。
 * 這個檔案不會寄信、不會連資料庫。
 */
import { preflight } from "../src/lib/mail-mode.ts";

console.log(preflight());
