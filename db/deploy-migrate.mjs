// Vercel 建置時自動跑的 migration 入口。
// 只在 Preview（或非 production 的本機測試）執行；正式環境一律跳過，migration 只能手動跑。
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;

if (env === "production") {
  console.log("正式環境不自動跑 migration");
  process.exit(0);
}

// Preview must be deliberately pinned to a separately verified test endpoint.
const expected = process.env.DIGIXMAS_PREVIEW_DB_HOST?.trim().toLowerCase();
let actual = "";
try { actual = new URL(process.env.DATABASE_URL_UNPOOLED ?? "").hostname.toLowerCase(); } catch { /* Refuse missing or invalid connection strings. */ }
if (env !== "preview" || !expected || !actual || actual !== expected) {
  console.error("未確認 Preview 的獨立資料庫目標，已停止 migration。請先設定並核對 DIGIXMAS_PREVIEW_DB_HOST 與直連目標。");
  process.exit(1);
}

// Vercel 的環境變數直接注入 process.env，不需要 .env.local。
const result = spawnSync(process.execPath, ["db/migrate.mjs"], { stdio: "inherit" });
process.exit(result.status ?? 1);
