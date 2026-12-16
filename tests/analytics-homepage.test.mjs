import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  eventPathname,
  homepageEvent,
  isHomeAnalyticsPath,
  isUsableOrigin,
  HOME_ANALYTICS_PATH,
} from '../src/app/home-analytics.ts';

const ORIGIN = 'https://digi-xmas.com';
const HOME_URL = 'https://digi-xmas.com/';

test('analytics is enabled only for the home pathname', () => {
  assert.equal(isHomeAnalyticsPath('/'), true);
  for (const path of ['/gift/abc123', '/promo/tok', '/login', '/studio', '/workshop', '/gift/abc/', '', undefined, null, '/?x=1']) {
    assert.equal(isHomeAnalyticsPath(path), false, String(path));
  }
});

test('a clean home pageview is sent as the full home url', () => {
  const event = { type: 'pageview', url: 'https://digi-xmas.com/', payload: { withReferrer: true } };
  assert.deepEqual(homepageEvent(event, { currentOrigin: ORIGIN }), {
    type: 'pageview',
    url: HOME_URL,
  });
  assert.notEqual(homepageEvent(event, { currentOrigin: ORIGIN }).url, HOME_ANALYTICS_PATH);
});

test('home pageview with query or hash is still sent as the bare full home url', () => {
  for (const url of [
    'https://digi-xmas.com/?utm_source=ig',
    'https://digi-xmas.com/?utm_source=fake&x=1',
    'https://digi-xmas.com/?ref=x#frag',
    'https://digi-xmas.com/#frag',
    'https://digi-xmas.com/?x=1#frag',
  ]) {
    const out = homepageEvent({ type: 'pageview', url }, { currentOrigin: ORIGIN });
    assert.deepEqual(out, { type: 'pageview', url: HOME_URL }, url);
  }
});

test('a home pageview with a same-site or origin-only referrer is still sent', () => {
  for (const referrer of [
    'https://www.threads.net/',
    'https://www.google.com/',
    'https://digi-xmas.com/gift/secret-token',
    'https://digi-xmas.com/',
  ]) {
    const out = homepageEvent(
      { type: 'pageview', url: 'https://digi-xmas.com/', payload: { withReferrer: true } },
      { currentOrigin: ORIGIN, referrer },
    );
    assert.deepEqual(out, { type: 'pageview', url: HOME_URL }, referrer);
  }
});

test('the emitted url never carries query, hash, a token or another path', () => {
  const event = { type: 'pageview', url: 'https://digi-xmas.com/?utm_source=ig#frag' };
  const out = homepageEvent(event, { currentOrigin: ORIGIN });
  assert.ok(out);
  assert.equal(out.url, HOME_URL);
  assert.equal(out.url.includes('?'), false);
  assert.equal(out.url.includes('#'), false);
  assert.equal(out.url.includes('utm_source'), false);
  assert.equal(new URL(out.url).pathname, '/');
});

test('non-home pageviews and non-pageview events are dropped, never rewritten', () => {
  for (const url of [
    'https://digi-xmas.com/gift/secret-token',
    'https://digi-xmas.com/gift/secret-token?from=email#day-3',
    'http://localhost:3000/gift/secret-token',
    'http://localhost:3000/workshop?previewLang=en',
    'https://digi-xmas.com/promo/tok',
    'https://digi-xmas.com/login',
    'https://digi-xmas.com/studio',
    'https://digi-xmas.com/workshop',
    'not a url ::',
  ]) {
    assert.equal(
      homepageEvent({ type: 'pageview', url }, { currentOrigin: ORIGIN }),
      null,
      url,
    );
  }
  assert.equal(homepageEvent({ type: 'event', url: 'https://digi-xmas.com/' }, { currentOrigin: ORIGIN }), null);
});

test('an origin that is not http(s) yields no event', () => {
  const event = { type: 'pageview', url: '/' };
  for (const origin of [undefined, null, '', '/', 'javascript:alert(1)', 'ftp://digi-xmas.com', 'digi-xmas.com', 42]) {
    assert.equal(homepageEvent(event, { currentOrigin: origin }), null, String(origin));
  }
  assert.equal(isUsableOrigin('https://digi-xmas.com'), true);
  assert.equal(isUsableOrigin('http://localhost:3000'), true);
  assert.equal(isUsableOrigin('ftp://digi-xmas.com'), false);
});

test('eventPathname resolves relative urls and rejects junk', () => {
  assert.equal(eventPathname('https://digi-xmas.com/', 'https://digi-xmas.com'), '/');
  assert.equal(eventPathname('/', 'https://digi-xmas.com'), '/');
  assert.equal(eventPathname('/?utm_source=ig', 'https://digi-xmas.com'), '/');
  assert.equal(eventPathname('https://digi-xmas.com/gift/a', 'https://digi-xmas.com'), '/gift/a');
  assert.equal(eventPathname('', 'https://digi-xmas.com'), '/');
  assert.equal(eventPathname('http://[::bad'), null);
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
  assert.equal(component.includes('beforeSend={beforeSend}'), true);
  assert.equal(component.includes('homepageEvent(event'), true);
  assert.equal(component.includes('location.search'), false, 'query string must not drop the event');
  assert.equal(component.includes('location.hash'), false, 'hash must not drop the event');
  assert.equal(component.includes('document.referrer'), true);
});

test('private cross-site referrers are blocked even without a payload flag', () => {
  for (const referrer of [
    'https://preview.test/gift/secret-token',
    'https://preview.test/received/secret-token',
    'https://preview.test/promo/secret-token',
    'https://example.test/?next=%2Fgift%2Fsecret-token',
    'https://example.test/#secret-token',
    'invalid',
  ]) {
    assert.equal(homepageEvent({ type: 'pageview', url: HOME_URL }, {
      currentOrigin: ORIGIN, referrer,
    }), null, referrer);
  }
});
