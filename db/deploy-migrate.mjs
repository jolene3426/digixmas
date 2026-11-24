// Vercel 建置時自動跑的 migration 入口。
// 只在 Preview（或非 production 的本機測試）執行；正式環境一律跳過，migration 只能手動跑。
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;

if (env === "production") {
  console.log("正式環境不自動跑 migration");
  process.exit(0);
}

// Vercel 的環境變數直接注入 process.env，不需要 .env.local。
const result = spawnSync(process.execPath, ["db/migrate.mjs"], { stdio: "inherit" });
process.exit(result.status ?? 1);
