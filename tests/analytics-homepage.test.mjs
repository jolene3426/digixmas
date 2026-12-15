import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  eventPathname,
  homepageEvent,
  isHomeAnalyticsPath,
  referrerIsProvablyEmpty,
  HOME_ANALYTICS_PATH,
} from '../src/app/home-analytics.ts';

test('analytics is enabled only for the home pathname', () => {
  assert.equal(isHomeAnalyticsPath('/'), true);
  for (const path of ['/gift/abc123', '/promo/tok', '/login', '/studio', '/workshop', '/gift/abc/', '', undefined, null, '/?x=1']) {
    assert.equal(isHomeAnalyticsPath(path), false, String(path));
  }
});

test('a clean home pageview with an empty referrer is sent as the bare home url', () => {
  const event = { type: 'pageview', url: 'https://digi-xmas.com/', payload: { withReferrer: false } };
  assert.deepEqual(homepageEvent(event, { currentOrigin: 'https://digi-xmas.com', referrer: '', withReferrer: true }), {
    type: 'pageview',
    url: HOME_ANALYTICS_PATH,
  });
});

test('non-home events are dropped, never rewritten to the home page', () => {
  for (const url of [
    'https://digi-xmas.com/gift/secret-token',
    'https://digi-xmas.com/gift/secret-token?from=email#day-3',
    'http://localhost:3000/workshop?previewLang=en',
    'https://digi-xmas.com/promo/tok',
    'https://digi-xmas.com/login',
    'not a url ::',
  ]) {
    assert.equal(
      homepageEvent({ type: 'pageview', url }, { currentOrigin: 'https://digi-xmas.com', referrer: '', withReferrer: true }),
      null,
      url,
    );
  }
  assert.equal(homepageEvent({ type: 'event', url: 'https://digi-xmas.com/' }, { referrer: '', withReferrer: true }), null);
});

test('home pageview with query or hash is dropped, not normalised', () => {
  for (const url of [
    'https://digi-xmas.com/?utm_source=fake&x=1',
    'https://digi-xmas.com/?ref=x#frag',
    'https://digi-xmas.com/#frag',
    'https://digi-xmas.com/?x=1#frag',
  ]) {
    assert.equal(
      homepageEvent({ type: 'pageview', url }, { currentOrigin: 'https://digi-xmas.com', referrer: '', withReferrer: true }),
      null,
      url,
    );
  }
});

test('a pageview whose referrer cannot be proven empty is dropped', () => {
  const event = { type: 'pageview', url: 'https://digi-xmas.com/' };
  const unprovable = ['https://digi-xmas.com/gift/secret-token', 'https://digi-xmas.com/', 'null', undefined, null, 42];
  for (const referrer of unprovable) {
    assert.equal(
      homepageEvent(event, { currentOrigin: 'https://digi-xmas.com', referrer, withReferrer: true }),
      null,
      String(referrer),
    );
  }
  assert.equal(referrerIsProvablyEmpty(''), true);
  assert.equal(referrerIsProvablyEmpty(undefined), false);
  assert.equal(referrerIsProvablyEmpty(null), false);
  assert.equal(referrerIsProvablyEmpty('https://x.test/'), false);
});

test('a pageview without a referrer (script will not attach one) is allowed', () => {
  const event = { type: 'pageview', url: 'https://digi-xmas.com/' };
  // Not asked to send a referrer, so a stale document.referrer is irrelevant.
  assert.deepEqual(homepageEvent(event, { currentOrigin: 'https://digi-xmas.com', referrer: 'https://x.test/y', withReferrer: false }), {
    type: 'pageview',
    url: '/',
  });
  assert.equal(homepageEvent(event, { currentOrigin: 'https://digi-xmas.com', withReferrer: true }), null);
});

test('eventPathname resolves relative urls and rejects junk', () => {
  assert.equal(eventPathname('https://digi-xmas.com/', 'https://digi-xmas.com'), '/');
  assert.equal(eventPathname('/', 'https://digi-xmas.com'), '/');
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
});

test('rejects a gift referrer even when the event URL itself is clean', () => {
  assert.equal(homepageEvent({type:'pageview', url:'/'}, {
    currentOrigin:'https://digi-xmas.com', withReferrer:true,
    referrer:'https://digi-xmas.com/gift/fake'
  }), null);
});
