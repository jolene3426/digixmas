import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePrivateStoreId, privateBlobToken, verifyPrivateStore } from '../src/lib/private-media-store.ts';

test('private token configuration accepts the Vercel-managed name without overriding an explicit token', () => {
  assert.equal(privateBlobToken({}), undefined);
  assert.equal(privateBlobToken({ DIGIXMAS_PRIVATE_BLOB_READ_WRITE_TOKEN: 'synthetic-managed-private' }), 'synthetic-managed-private');
  assert.equal(privateBlobToken({ BLOB_READ_WRITE_TOKEN: 'synthetic-managed' }), 'synthetic-managed');
  assert.equal(privateBlobToken({ DIGIXMAS_PRIVATE_BLOB_TOKEN: 'synthetic-explicit', BLOB_READ_WRITE_TOKEN: 'synthetic-managed' }), 'synthetic-explicit');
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
