import { test } from 'node:test';
import assert from 'node:assert/strict';
import { languageFromRequestSignals } from '../src/lib/request-language.ts';

test('a Taiwan request with no saved choice is Traditional Chinese', () => {
  assert.deepEqual(languageFromRequestSignals({ country: 'TW', cookie: undefined }), { lang: 'zh', manual: false });
  assert.deepEqual(languageFromRequestSignals({ country: 'tw', cookie: null }), { lang: 'zh', manual: false });
});

test('a manual choice wins over the country and stays the saved language', () => {
  assert.deepEqual(languageFromRequestSignals({ country: 'TW', cookie: 'en' }), { lang: 'en', manual: true });
  assert.deepEqual(languageFromRequestSignals({ country: 'US', cookie: 'zh' }), { lang: 'zh', manual: true });
});

test('non-Taiwan requests and a missing country stay English', () => {
  assert.deepEqual(languageFromRequestSignals({ country: 'US', cookie: undefined }), { lang: 'en', manual: false });
  assert.deepEqual(languageFromRequestSignals({ country: 'JP', cookie: '' }), { lang: 'en', manual: false });
  assert.deepEqual(languageFromRequestSignals({ country: null, cookie: undefined }), { lang: 'en', manual: false });
  assert.deepEqual(languageFromRequestSignals({ country: 'TW', cookie: 'fr' }), { lang: 'zh', manual: false });
});
