import { neon } from "@neondatabase/serverless";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 依檔名排序執行 db/migrations 下還沒跑過的 .sql，並記錄在 digixmas.migrations。
// 優先未過 pooler 的直連字串：migration 需要單一連線跑 DDL，pooler 會擋。
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("缺少 DATABASE_URL_UNPOOLED 或 DATABASE_URL；請在 .env.local 設定 Neon dev 分支的連線字串。");
  process.exit(1);
}
const sql = neon(url);
const dir = join(import.meta.dirname, "migrations");

await sql`create schema if not exists digixmas`;
await sql`create table if not exists digixmas.migrations (name text primary key, ran_at timestamptz not null default now())`;
const done = new Set((await sql`select name from digixmas.migrations`).map((r) => r.name));

for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) {
    console.log("跳過", file);
    continue;
  }
  const body = readFileSync(join(dir, file), "utf8");
  // 逐句執行：Neon 的 HTTP 介面一次只接受一句。先移除整行註解再按分號切，
  // 避免 comment 行擋在語句之間讓切分失效。
  const statements = body
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await sql.query(statement);
  }
  await sql`insert into digixmas.migrations (name) values (${file})`;
  console.log("套用", file);
}
console.log("完成");
