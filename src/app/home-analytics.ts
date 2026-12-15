// Vercel Web Analytics is mounted only inside the public sender landing page,
// and only when that page is served at the home path "/". Every other route
// (receiver gift links, promo, sign-in, studio, workshop) never renders the
// analytics component, so it injects no script and sends no event at all.
//
// The event sent for the home page is rebuilt from scratch: type "pageview",
// url "/". It never carries the current query string, the fragment/hash, or
// the path of the previous page the visitor came from. Receiver links carry a
// gift token in the path, and that token must never reach analytics.

export const HOME_ANALYTICS_PATH = "/";

export type AnalyticsEvent = { type: "pageview" | "event"; url: string };

// Whether the home analytics component may be rendered for this pathname.
export function isHomeAnalyticsPath(pathname: string | null | undefined): boolean {
  return pathname === HOME_ANALYTICS_PATH;
}

// Filter handed to Vercel Analytics as `beforeSend`. Returns the single clean
// homepage pageview event and drops everything else.
export function homepageEvent(event: AnalyticsEvent): AnalyticsEvent | null {
  return event.type === "pageview" ? { type: "pageview", url: HOME_ANALYTICS_PATH } : null;
}
