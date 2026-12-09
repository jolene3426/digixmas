import 'server-only';
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let client: NeonQueryFunction<false, false> | null = null;

/** 沒設定 DATABASE_URL 時直接拋錯，避免誤用記憶體假儲存。 */
export function sql(): NeonQueryFunction<false, false> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("缺少 DATABASE_URL；請在 .env.local 設定 Neon 連線字串。");
  client ??= neon(url);
  return client;
}

export const isDbConfigured = () => Boolean(process.env.DATABASE_URL);
