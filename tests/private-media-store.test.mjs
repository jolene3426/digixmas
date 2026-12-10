import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStore, verifyPrivateStoreCached } from '../src/lib/private-media-store.ts';

test('private token configuration accepts the Vercel-managed name without overriding an explicit token', () => {
  assert.equal(privateBlobToken({}), undefined);
  assert.equal(privateBlobToken({ DIGIXMAS_PRIVATE_BLOB_READ_WRITE_TOKEN: 'synthetic-managed-private' }), 'synthetic-managed-private');
  assert.equal(privateBlobToken({ BLOB_READ_WRITE_TOKEN: 'synthetic-managed' }), 'synthetic-managed');
  assert.equal(privateBlobToken({ DIGIXMAS_PRIVATE_BLOB_TOKEN: 'synthetic-explicit', BLOB_READ_WRITE_TOKEN: 'synthetic-managed' }), 'synthetic-explicit');
});

test('private marker cache is bounded, token scoped, and never caches failures', async t => {
  t.mock.timers.enable({apis:['Date'], now: 1000});
  const marker = {pathname:'digixmas-private-store-check',url:'https://cachetest.private.blob.vercel-storage.com/digixmas-private-store-check'};
  let calls=0;
  const lookup=async () => { calls++; return marker; };
  assert.deepEqual(await Promise.all([verifyPrivateStoreCached('cachetest','fake-a',lookup),verifyPrivateStoreCached('cachetest','fake-a',lookup)]),[true,true]);
  assert.equal(calls,1);
  assert.equal(await verifyPrivateStoreCached('cachetest','fake-b',lookup),true);
  assert.equal(calls,2);
  t.mock.timers.tick(30_001);
  assert.equal(await verifyPrivateStoreCached('cachetest','fake-a',lookup),true);
  assert.equal(calls,3);
  let failures=0;
  const fail=async () => { failures++; throw new Error('offline'); };
  assert.equal(await verifyPrivateStoreCached('cachetest','fake-c',fail),false);
  assert.equal(await verifyPrivateStoreCached('cachetest','fake-c',fail),false);
  assert.equal(failures,2);
});

test('managed store IDs normalize to the private Blob host prefix', () => {
  assert.equal(normalizePrivateStoreId('store_AlUIVwayWODeygLy'), 'aluivwaywodeygly');
  assert.equal(normalizePrivateStoreId('example123'), 'example123');
  assert.equal(normalizePrivateStoreId('store_bad-id'), undefined);
  assert.equal(normalizePrivateStoreId(undefined), undefined);
});

test('upload requires a verified marker in the configured private store', async () => {
  const marker = { pathname: 'digixmas-private-store-check', url: 'https://example123.private.blob.vercel-storage.com/digixmas-private-store-check' };
  assert.equal(await verifyPrivateStore('example123', async () => marker), true);
  assert.equal(await verifyPrivateStore('store_Example123', async () => marker), true);
  assert.equal(await verifyPrivateStore('example123', async () => ({ ...marker, url: marker.url.replace('.private.', '.public.') })), false);
  assert.equal(await verifyPrivateStore('wrongstore', async () => marker), false);
  assert.equal(await verifyPrivateStore('example123', async () => ({ ...marker, pathname: 'other' })), false);
  assert.equal(await verifyPrivateStore('example123', async () => { throw new Error('offline'); }), false);
});
