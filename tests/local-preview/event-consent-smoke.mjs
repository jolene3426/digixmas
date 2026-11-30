import assert from 'node:assert/strict';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid local port');
const base = `http://127.0.0.1:${port}`;
async function login(user) {
  const response = await fetch(`${base}/api/test/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user }) });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
async function request(cookie, method, body) {
  const response = await fetch(`${base}/api/event-consent`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}
const alice = await login('alice'), bob = await login('bob');
assert.equal((await request(null, 'GET')).status, 401);
assert.equal((await request(null, 'PUT', { consent: true })).status, 401);
assert.equal((await request(alice, 'GET')).body.consent, false);
assert.equal((await request(alice, 'PUT', { consent: 'true' })).status, 400);
assert.equal((await request(alice, 'PUT', { consent: true, email: 'bob@example.test' })).status, 400);
assert.equal((await request(alice, 'PUT', { consent: true })).body.consent, true);
assert.equal((await request(bob, 'GET')).body.consent, false);
assert.equal((await request(alice, 'PUT', { consent: false })).body.consent, false);
assert.equal((await request(alice, 'GET')).body.consent, false);
assert.equal((await request(alice, 'PUT', { consent: true })).body.consent, true);
console.log('PASS local HTTP: account-scoped event consent, validation, opt-out and re-consent');
