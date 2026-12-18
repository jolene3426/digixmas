// Test fixture: the HTTP handlers call `auth()` and `sql()`; both are replaced
// here so the real route code runs against an in-memory database and a
// synthetic session. Nothing here can reach a real deployment.
import { mock } from 'node:test';
import * as dbModule from '../../src/lib/db.ts';

const SRC = new URL('../../src/', import.meta.url).href;

/** Mutable holders so each test can swap session and database without re-mocking. */
const stubState = { email: null, client: null };

/**
 * Install auth + database stubs. Pass `email: null` for a signed-out visitor.
 * Handlers are imported with a cache-busting query so each import re-reads the
 * stubs instead of keeping the ones from a previous test.
 */
export function stubServer(t, { email, name = 'Test sender', client, env = {} }) {
  // Module mocks are process-global and can be registered only once per module
  // path; swapping the session/database for each test is done through these
  // mutable holders instead of re-mocking.
  stubState.email = email ?? null;
  stubState.name = name;
  stubState.client = client;
  if (!stubState.installed) {
    stubState.installed = true;
    mock.module('@/auth', { defaultExport: {}, namedExports: { auth: async () => (stubState.email ? { user: { email: stubState.email, name: stubState.name } } : null) } });
    // Narrow stand-in for `src/lib/db.ts` only: same exports, pointed at the
    // in-memory database. Tests never reach a real connection.
    mock.module('@/lib/db', {
      namedExports: {
        ...dbModule,
        isDbConfigured: () => true,
        sql: () => stubState.client,
      },
    });
  }
  const saved = {};
  for (const [key, value] of Object.entries(env)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

let counter = 0;
/** Import a route module fresh, after the stubs above are in place. */
export async function loadRoute(path) {
  counter += 1;
  return import(`${SRC}app/api/${path}/route.ts?stub=${counter}`);
}

export function post(body) {
  return new Request('http://127.0.0.1/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
