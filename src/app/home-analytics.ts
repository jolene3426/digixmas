// Vercel Web Analytics is mounted only inside the public sender landing page,
// and only when that page is served at the home path "/". Every other route
// (receiver gift links, promo, sign-in, studio, workshop) never renders the
// analytics component, so it injects no script and sends no event at all.
//
// The filter below only ever emits the public home page:
//   - an event that is not a pageview for the home path is dropped (null)
//   - a home pageview is sent as the full home URL `${origin}/` — the Vercel
//     collector rejects a bare "/" in `o` (it must start with http(s)://).
//     Query strings, hashes and the referrer are intentionally discarded so
//     the emitted url is always exactly the public home page.
//   - a pageview for another route is dropped (null), never rewritten to "/".
//
// Why the referrer is no longer a filter input: the Vercel script itself
// omits `r` when the referrer contains this host (same-site), so a gift link
// on this site never leaks a token through `r`. `beforeSend` cannot edit `r`
// (only `url`), and the only other option would be to drop the event, which
// erases legitimate arrivals from Threads / Google / utm links.

export const HOME_ANALYTICS_PATH = "/";

export type AnalyticsEvent = {
  type: "pageview" | "event";
  url: string;
  payload?: { withReferrer?: boolean; [key: string]: unknown };
};

// Whether the home analytics component may be rendered for this pathname.
export function isHomeAnalyticsPath(pathname: string | null | undefined): boolean {
  return pathname === HOME_ANALYTICS_PATH;
}

// An origin we can safely build an absolute URL from: http:// or https:// only.
export function isUsableOrigin(origin: unknown): origin is string {
  return typeof origin === "string" && /^https?:\/\/[^/\s]+/i.test(origin);
}

// Parses the event URL against the current page origin (if any). Returns null
// when the URL cannot be parsed. Query string and hash are ignored here.
export function eventPathname(url: string, origin?: string): string | null {
  try {
    const base = isUsableOrigin(origin) ? origin : "https://placeholder.invalid";
    return new URL(url, base).pathname;
  } catch {
    return null;
  }
}

// Filter handed to Vercel Analytics as `beforeSend`.
//
// `currentOrigin` is location.origin of the page where the event was created.
// Every accepted event is rewritten to `${currentOrigin}/` — no query, no
// hash, no other path, no token.
export function homepageEvent(
  event: AnalyticsEvent,
  reference: { currentOrigin?: string } = {},
): AnalyticsEvent | null {
  if (!event || event.type !== "pageview") return null;
  if (!isUsableOrigin(reference.currentOrigin)) return null;
  const path = eventPathname(event.url, reference.currentOrigin);
  if (path !== HOME_ANALYTICS_PATH) return null;
  return { type: "pageview", url: `${reference.currentOrigin}/` };
}
