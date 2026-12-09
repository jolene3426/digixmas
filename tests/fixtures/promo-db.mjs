// Test fixture only: an in-memory PGlite database with every committed
// migration applied. No connection string, no remote host, nothing shared.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = 'db/migrations/';

/**
 * Mirrors how the app's database client is shaped: values passed separately
 * from SQL text, so the stores never interpolate user input.
 */
export function createStatementClient(db) {
  async function run(text, values = []) {
    return (await db.query(text, values)).rows;
  }
  return {
    query: (text, values) => run(text, values),
    transaction: async build => {
      const statements = build({ query: (text, values) => ({ text, values }) });
      return db.transaction(tx => statements.map(statement => tx.query(statement.text, statement.values)));
    },
  };
}

/** A fresh database with every migration applied; closed automatically. */
export async function freshPromoDb(t, directory) {
  const db = directory ? new PGlite(directory) : new PGlite();
  t?.after(() => db.close());
  for (const file of readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(`${MIGRATIONS}${file}`, 'utf8'));
  }
  return { db, client: createStatementClient(db) };
}

/**
 * Insert a promo with a raw token that only lives in the returned object, in
 * exactly the shape the admin CLI writes: sha256 hex of the 32 random bytes.
 */
export async function issuePromo(client, { batch = 'friends', count = 1, bonus = 2, expiresAt = null, label = null } = {}) {
  if (!expiresAt) expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  const tokens = [];
  for (let index = 0; index < count; index += 1) {
    const bytes = randomBytes(32);
    const token = bytes.toString('base64url');
    await client.query(
      'INSERT INTO digixmas.promo_codes (token_hash,batch,label,created_by,bonus_calendars,expires_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [createHash('sha256').update(bytes).digest('hex'), batch, label, 'operator@example.test', bonus, expiresAt.toISOString()],
    );
    tokens.push(token);
  }
  return { tokens };
}
