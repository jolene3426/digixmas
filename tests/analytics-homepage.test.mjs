import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homepageEvent, isHomeAnalyticsPath, HOME_ANALYTICS_PATH } from '../src/app/home-analytics.ts';

test('analytics is enabled only for the home pathname', () => {
  assert.equal(isHomeAnalyticsPath('/'), true);
  for (const path of ['/gift/abc123', '/promo/tok', '/login', '/studio', '/workshop', '/gift/abc/', '', undefined, null, '/?x=1']) {
    assert.equal(isHomeAnalyticsPath(path), false, String(path));
  }
});

test('homepage pageview is replaced with a bare url and other events are dropped', () => {
  for (const url of [
    'https://digi-xmas.com/?ref=x#top',
    'https://digi-xmas.com/gift/secret-token?from=email#day-3',
    'http://localhost:3000/workshop?previewLang=en',
    '',
  ]) {
    assert.deepEqual(homepageEvent({ type: 'pageview', url }), { type: 'pageview', url: HOME_ANALYTICS_PATH });
  }
  assert.equal(homepageEvent({ type: 'event', url: '/x' }), null);
});

test('analytics is mounted only inside the sender landing page, not the root layout', async () => {
  const layout = await readFile(new URL('../src/app/layout.tsx', import.meta.url), 'utf8');
  assert.equal(layout.includes('@vercel/analytics'), false);
  assert.equal(layout.includes('<Analytics'), false);
  const landing = await readFile(new URL('../src/app/sender-landing/sender-landing.tsx', import.meta.url), 'utf8');
  assert.equal(landing.includes('<HomeAnalytics />'), true);
  assert.equal(landing.includes('from "./home-analytics"'), true);
  const component = await readFile(new URL('../src/app/sender-landing/home-analytics.tsx', import.meta.url), 'utf8');
  assert.equal(component.includes('isHomeAnalyticsPath'), true);
  assert.equal(component.includes('beforeSend={homepageEvent}'), true);
});
