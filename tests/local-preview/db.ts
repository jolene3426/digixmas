import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

type Query = { text: string; values: unknown[] };
const globalDb = globalThis as typeof globalThis & { __digixmasLocalDb?: Promise<PGlite> };
async function initialize() {
  if (process.env.DX_LOCAL_PREVIEW !== '1' || process.env.NODE_ENV !== 'development' || !process.env.DX_LOCAL_DB) throw new Error('Local preview only');
  const db = new PGlite(process.env.DX_LOCAL_DB);
  const exists = await db.query<{name: string | null}>("SELECT to_regclass('digixmas.account_profiles') AS name");
  if (!exists.rows[0]?.name) {
    const dir = join(process.cwd(), 'db/migrations');
    for (const file of (await readdir(dir)).filter(name => /^\d+_.*\.sql$/.test(name)).sort()) await db.exec(await readFile(join(dir, file), 'utf8'));
  }
  return db;
}
const ready = () => globalDb.__digixmasLocalDb ??= initialize();
export const isDbConfigured = () => process.env.DX_LOCAL_PREVIEW === '1' && process.env.NODE_ENV === 'development';
export function sql() {
  const tag = async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const text = parts.reduce((out, part, index) => out + part + (index < values.length ? `$${index + 1}` : ''), '');
    return (await (await ready()).query(text, values)).rows;
  };
  tag.query = async (text: string, values: unknown[] = []) => (await (await ready()).query(text, values)).rows;
  tag.transaction = async (build: (tx: {query: (text: string, values?: unknown[]) => Query}) => Query[]) => {
    const requests = build({query:(text,values=[])=>({text,values})});
    return (await ready()).transaction(async tx => {const rows=[];for(const request of requests) rows.push((await tx.query(request.text,request.values)).rows);return rows;});
  };
  return tag;
}
