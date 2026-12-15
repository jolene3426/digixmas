// Vercel Web Analytics is mounted only inside the public sender landing page,
// and only when that page is served at the home path "/". Every other route
// (receiver gift links, promo, sign-in, studio, workshop) never renders the
// analytics component, so it injects no script and sends no event at all.
//
// The filter below is deliberately lossy, never rewrites:
//   - an event that is not a pageview for the home path is dropped (null)
//   - a pageview whose URL is not the bare home path (query string, hash,
//     another route) is dropped (null) instead of being turned into "/"
//   - the Vercel script attaches `r` (the referrer) to the first pageview.
//     A receiver gift link has the gift token in its path, so if we cannot
//     prove the referrer is empty, the whole event is dropped.
//
// Vercel's script drops the request when beforeSend returns null:
//   `h && (d = h.url, r = h.payload ?? r)` ... `if (!1 === h || null === h) return`
// and a falsy `r` makes the `r` field disappear from the POST body.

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

// Parses the event URL against the current page origin (if any). Returns null
// when the URL cannot be parsed or carries a query string or hash.
export function eventPathname(url: string, origin?: string): string | null {
  try {
    const base = origin && /^https?:\/\//.test(origin) ? origin : "https://placeholder.invalid";
    const parsed = new URL(url, base);
    if (parsed.search !== "" || parsed.hash !== "") return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

// Reads a stable "can the referrer be proven empty?" answer from the document.
// A non-empty referrer is unreadable (opaque), so we cannot prove anything.
export function referrerIsProvablyEmpty(ref: unknown): boolean {
  return typeof ref === "string" && ref === "";
}

// Filter handed to Vercel Analytics as `beforeSend`.
//
// `currentOrigin` is location.origin of the page where the event was created.
// `referrer` is the referrer value the event would carry: when `withReferrer`
// is set, the script reads document.referrer; otherwise the referrer is not
// sent at all (and the first-pageview flag only applies once).
export function homepageEvent(
  event: AnalyticsEvent,
  reference: { currentOrigin?: string; referrer?: unknown; withReferrer?: boolean } = {},
): AnalyticsEvent | null {
  if (!event || event.type !== "pageview") return null;
  const path = eventPathname(event.url, reference.currentOrigin);
  if (path !== HOME_ANALYTICS_PATH) return null;
  // If the script would attach a referrer and we cannot prove it is empty,
  // drop the whole event rather than risk sending a gift link upstream.
  if (reference.withReferrer === true && !referrerIsProvablyEmpty(reference.referrer)) return null;
  return { type: "pageview", url: HOME_ANALYTICS_PATH };
}
