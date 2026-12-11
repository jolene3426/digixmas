import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  attemptCanDiscard,
  attemptMatchesGifts,
  closeAttempt,
  newAttempt,
  prepareAttempt,
  resolveAttemptForReplacement,
  submitAttempt,
} from '../src/app/studio/unified-submission.ts';

const studio = readFileSync(new URL('../src/app/studio/studio.tsx', import.meta.url), 'utf8');

function gifts() {
  return [
    { type: 'photo', photo: 'data:image/jpeg;base64,aGVsbG8=', caption: '', frame: 0 },
    ...Array.from({ length: 6 }, () => ({ type: 'snow' })),
  ];
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function installServer({ quotaFailures = 0 } = {}) {
  const calls = { register: 0, probe: 0, finalize: 0, close: 0, payload: null };
  let uploaded = false;
  globalThis.window = { location: { origin: 'https://example.test' } };
  globalThis.fetch = async (path, options = {}) => {
    const url = String(path);
    if (url.startsWith('data:')) return new Response(new Blob(['hello'], { type: 'image/jpeg' }));
    if (url === '/api/gift/submissions' && options.method === 'POST') {
      calls.register += 1;
      if (quotaFailures > 0) {
        quotaFailures -= 1;
        return json({ error: 'quota-exceeded' }, 402);
      }
      return json({ status: 'preparing' });
    }
    if (url.startsWith('/api/gift/media?')) {
      calls.probe += 1;
      return uploaded ? json({ status: 'ready' }) : json({ error: 'not-found' }, 404);
    }
    if (url === '/api/gift/finalize') {
      calls.finalize += 1;
      calls.payload = JSON.parse(options.body);
      return json({ shareUrl: `https://example.test/gift/${calls.payload.idempotencyKey}`, calendarId: calls.payload.idempotencyKey });
    }
    if (/^\/api\/gift\/submissions\/[^/]+$/.test(url) && (!options.method || options.method === 'GET')) {
      return json({ status: 'preparing' });
    }
    if (/^\/api\/gift\/submissions\/[^/]+$/.test(url) && options.method === 'PATCH') {
      calls.close += 1;
      return json({ status: 'failed' });
    }
    throw new Error(`Unexpected fetch ${options.method ?? 'GET'} ${url}`);
  };
  return {
    calls,
    uploadFile: async () => { uploaded = true; },
    markUploaded: () => { uploaded = true; },
  };
}

test('preview preparation uploads before recipient is known and confirm reuses it', async () => {
  const server = installServer();
  let uploads = 0;
  const attempt = newAttempt(gifts(), '', 'zh');

  await prepareAttempt(attempt, async (...args) => { uploads += 1; return server.uploadFile(...args); });
  assert.equal(server.calls.register, 1);
  assert.equal(uploads, 1);
  assert.equal(server.calls.finalize, 0);

  attempt.recipient = 'Later Friend';
  const link = await submitAttempt(attempt, async () => { uploads += 1; });
  assert.match(link, /\/gift\//);
  assert.equal(server.calls.register, 1, 'confirm must not register again');
  assert.equal(uploads, 1, 'confirm must not upload again');
  assert.equal(server.calls.finalize, 1);
  assert.equal(server.calls.payload.recipientName, 'Later Friend');
});

test('confirm awaits the same in-flight preparation', async () => {
  const server = installServer();
  let releaseUpload;
  let uploads = 0;
  const attempt = newAttempt(gifts(), 'Friend', 'en');
  const preparation = prepareAttempt(attempt, async () => {
    uploads += 1;
    await new Promise(resolve => { releaseUpload = resolve; });
    server.markUploaded();
  });
  // Let register + probe finish so the upload is genuinely in flight.
  while (!releaseUpload) await new Promise(resolve => setTimeout(resolve, 0));
  const submission = submitAttempt(attempt, async () => { uploads += 1; });
  releaseUpload();
  await preparation;
  await submission;
  assert.equal(server.calls.register, 1);
  assert.equal(uploads, 1);
  assert.equal(server.calls.finalize, 1);
});

test('failed pre-upload can be retried by confirm without re-registering', async () => {
  const server = installServer();
  let uploads = 0;
  const attempt = newAttempt(gifts(), 'Friend', 'zh');
  await assert.rejects(
    prepareAttempt(attempt, async () => { uploads += 1; throw new Error('network down'); }),
    /network down/,
  );
  await submitAttempt(attempt, async (...args) => { uploads += 1; return server.uploadFile(...args); });
  assert.equal(server.calls.register, 1);
  assert.equal(uploads, 2);
  assert.equal(server.calls.finalize, 1);
});

test('quota failure during preview leaves the attempt reusable after unlock', async () => {
  const server = installServer({ quotaFailures: 1 });
  let uploads = 0;
  const attempt = newAttempt(gifts(), '', 'zh');
  await assert.rejects(
    prepareAttempt(attempt, async () => { uploads += 1; }),
    error => error.kind === 'quota',
  );
  assert.equal(uploads, 0, 'quota refusal happens before media upload');

  attempt.recipient = 'Friend';
  await submitAttempt(attempt, async (...args) => { uploads += 1; return server.uploadFile(...args); });
  assert.equal(server.calls.register, 2, 'confirm retries registration after quota lifts');
  assert.equal(uploads, 1);
  assert.equal(server.calls.finalize, 1);
});

test('changing order or content invalidates the prepared attempt identity', async () => {
  const original = gifts();
  const attempt = newAttempt(original, '', 'zh');
  assert.equal(attemptMatchesGifts(attempt, original), true);
  assert.equal(attemptMatchesGifts(attempt, [...original].reverse()), false);
  assert.equal(attemptMatchesGifts(attempt, [{ ...original[0] }, ...original.slice(1)]), false);
});

test('closing a discarded attempt waits for in-flight upload, then closes once', async () => {
  const server = installServer();
  let releaseUpload;
  const attempt = newAttempt(gifts(), '', 'zh');
  const preparation = prepareAttempt(attempt, async () => {
    await new Promise(resolve => { releaseUpload = resolve; });
    server.markUploaded();
  });
  while (!releaseUpload) await new Promise(resolve => setTimeout(resolve, 0));
  const closing = closeAttempt(attempt);
  assert.equal(server.calls.close, 0, 'close must not race ahead of preparation');
  releaseUpload();
  await preparation;
  assert.equal(await closing, 'failed');
  assert.equal(server.calls.close, 1);
  await assert.rejects(submitAttempt(attempt), error => error.kind === 'closed');
  assert.equal(server.calls.finalize, 0);
});

test('studio starts pre-upload on entering preview and discards stale attempts on edit', () => {
  assert.match(studio, /onNext=\{\(\) => void enterPreview\(\)\}/);
  assert.match(studio, /void prepareAttempt\(attempt\.current\)\.catch/);
  assert.match(studio, /if \(attempt\.current && !attemptMatchesGifts\(attempt\.current, next\)\) discardAttempt\(\);/);
  // Pre-upload must not lock preview into the retry state before confirm.
  const enterPreview = studio.slice(studio.indexOf('async function enterPreview()'), studio.indexOf('useEffect(() => {\n    if (!signedIn)'));
  assert.doesNotMatch(enterPreview, /setAttemptActive\(true\)/);
});


test('uncertain finalize plus failed close retains and retries the same attempt', async () => {
  const calls = { register: 0, finalize: 0, status: 0, close: 0, finalizeCodes: [] };
  let uploaded = false;
  let serverStatus = 'preparing';
  let loseFinalizeResponse = true;
  let loseStatusResponse = true;
  let loseCloseResponse = true;
  globalThis.window = { location: { origin: 'https://example.test' } };
  globalThis.fetch = async (path, options = {}) => {
    const url = String(path);
    if (url.startsWith('data:')) return new Response(new Blob(['hello'], { type: 'image/jpeg' }));
    if (url === '/api/gift/submissions' && options.method === 'POST') {
      calls.register += 1;
      return json({ status: serverStatus, ...(serverStatus === 'succeeded' ? { calendarId: attempt.code } : {}) });
    }
    if (url.startsWith('/api/gift/media?')) return uploaded ? json({ status: 'ready' }) : json({ error: 'not-found' }, 404);
    if (url === '/api/gift/finalize') {
      calls.finalize += 1;
      const payload = JSON.parse(options.body);
      calls.finalizeCodes.push(payload.idempotencyKey);
      serverStatus = 'succeeded';
      if (loseFinalizeResponse) {
        loseFinalizeResponse = false;
        throw new TypeError('network down after finalize');
      }
      return json({ shareUrl: `https://example.test/gift/${payload.idempotencyKey}`, calendarId: payload.idempotencyKey });
    }
    if (/^\/api\/gift\/submissions\/[^/]+$/.test(url) && (!options.method || options.method === 'GET')) {
      calls.status += 1;
      if (loseStatusResponse) {
        loseStatusResponse = false;
        throw new TypeError('network down during status check');
      }
      return json({ status: serverStatus, ...(serverStatus === 'succeeded' ? { calendarId: attempt.code } : {}) });
    }
    if (/^\/api\/gift\/submissions\/[^/]+$/.test(url) && (!options.method || options.method === 'GET')) {
      return json({ status: 'preparing' });
    }
    if (/^\/api\/gift\/submissions\/[^/]+$/.test(url) && options.method === 'PATCH') {
      calls.close += 1;
      if (loseCloseResponse) {
        loseCloseResponse = false;
        throw new TypeError('network down during close');
      }
      return json({ status: serverStatus, ...(serverStatus === 'succeeded' ? { calendarId: attempt.code } : {}) });
    }
    throw new Error(`Unexpected fetch ${options.method ?? 'GET'} ${url}`);
  };
  const attempt = newAttempt(gifts(), 'Friend', 'zh');
  const originalCode = attempt.code;

  await assert.rejects(
    submitAttempt(attempt, async () => { uploaded = true; }),
    error => error.kind === 'unconfirmed' && !error.attemptDropped,
  );
  assert.equal(attempt.finalizeUncertain, true);
  assert.equal(attemptCanDiscard(attempt), false);

  await assert.rejects(closeAttempt(attempt), error => error.kind === 'connection' && !error.responseReceived);
  assert.equal(attempt.code, originalCode);
  assert.equal(attempt.closeUncertain, true);
  assert.equal(attemptCanDiscard(attempt), false, 'failed close must not make the attempt replaceable');

  const link = await submitAttempt(attempt, async () => { throw new Error('must not upload again'); });
  assert.equal(link, `https://example.test/gift/${originalCode}`);
  assert.equal(calls.finalize, 1, 'status resolution must not create a second calendar');
  assert.deepEqual(calls.finalizeCodes, [originalCode]);
  assert.equal(calls.close, 1);
});

test('replacement resolution only releases an uncertain attempt after server proof', async () => {
  const server = installServer();
  const attempt = newAttempt(gifts(), 'Friend', 'zh');
  await prepareAttempt(attempt, server.uploadFile);
  assert.equal(attemptCanDiscard(attempt), false, 'registered preparing attempt needs a successful close');
  assert.equal(await resolveAttemptForReplacement(attempt), null);
  assert.equal(server.calls.close, 1);
  assert.equal(attemptCanDiscard(attempt), true);
});

test('studio never drops an uncertain attempt on edit, leave, or workshop paths', () => {
  assert.match(studio, /if \(attemptCanDiscard\(discarded\)\)/);
  assert.match(studio, /resolveAttemptForReplacement\(discarded\)/);
  assert.match(studio, /async function checkSubmissionStatus\(\)[\s\S]*?resolveAttemptBeforeReplacement\(\)/);
  assert.match(studio, /async function enterPreview\(\)[\s\S]*?resolveAttemptBeforeReplacement\(\)/);
  assert.match(studio, /attemptCanDiscard\(attempt\.current\)/);
  assert.doesNotMatch(studio, /void closeAttempt\(discarded\)/);
});
