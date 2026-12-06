import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { saveFeedback } from '../src/lib/feedback.ts';

test('feedback validates fields and persists exactly one note per account and retry key', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('CREATE SCHEMA digixmas');
  await db.exec(readFileSync(new URL('../db/migrations/019_feedback.sql', import.meta.url), 'utf8'));
  const client = { query: async (sql, args) => (await db.query(sql,args)).rows };
  const input = { requestId: 'c40ec770-ac39-4ba9-a71c-fcc06fc5b7c7', name: ' Alex ', role: 'sender', note: ' Hello ' };
  assert.equal(await saveFeedback(client, 'alice@example.test', { ...input, note: '  ' }), false);
  assert.equal(await saveFeedback(client, 'alice@example.test', input), true);
  assert.equal(await saveFeedback(client, 'alice@example.test', input), true);
  assert.equal(await saveFeedback(client, 'bob@example.test', input), true);
  const rows = await client.query('SELECT account_email,name,role,note FROM digixmas.feedback ORDER BY account_email');
  assert.deepEqual(rows, ['alice','bob'].map(account => ({account_email: account+'@example.test',name:'Alex',role:'sender',note:'Hello'})));
});
