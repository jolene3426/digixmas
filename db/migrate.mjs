import { neon } from "@neondatabase/serverless";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 依檔名排序執行 db/migrations 下還沒跑過的 .sql，並記錄在 digixmas.migrations。
const url = process.env.DATABASE_URL;
if (!url) { console.error("缺少 DATABASE_URL"); process.exit(1); }
const sql = neon(url);
const dir = join(import.meta.dirname, "migrations");

await sql`create schema if not exists digixmas`;
await sql`create table if not exists digixmas.migrations (name text primary key, ran_at timestamptz not null default now())`;
const done = new Set((await sql`select name from digixmas.migrations`).map(r => r.name as string));

for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
  if (done.has(file)) { console.log("跳過", file); continue; }
  const body = readFileSync(join(dir, file), "utf8");
  for (const statement of body.split(/;\s*\n(?=(?:create|insert|alter|drop|comment)\b)/i).map(s => s.trim()).filter(Boolean)) {
    await sql.query(statement.replace(/;$/, ""));
  }
  await sql`insert into digixmas.migrations (name) values (${file})`;
  console.log("套用", file);
}
console.log("完成");
