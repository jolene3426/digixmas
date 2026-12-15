"use client";

import { Analytics } from "@vercel/analytics/next";
import { useEffect, useMemo } from "react";
import { usePathname } from "next/navigation";
import { homepageEvent, isHomeAnalyticsPath, type AnalyticsEvent } from "../home-analytics";

// Mounted inside the sender landing page only. Even if the component lingers
// while Next navigates away from "/", it stops rendering <Analytics /> on any
// other pathname so no further pageview can be queued.
export default function HomeAnalytics() {
  const pathname = usePathname();
  const onHome = isHomeAnalyticsPath(pathname);

  // The Vercel script reads `document.referrer` for the first pageview. When
  // the visitor arrived from a receiver gift link (a full page load or a soft
  // navigation), that referrer carries the gift token. Hide it while we are on
  // the public home page only, so the script sees an empty string. If the
  // property cannot be hidden, the filter below drops the event when the
  // referrer cannot be proven empty.
  useEffect(() => {
    if (!onHome) return;
    const previous = Object.getOwnPropertyDescriptor(Document.prototype, "referrer");
    try {
      Object.defineProperty(document, "referrer", { configurable: true, get: () => "" });
    } catch {
      // Not patchable in this browser; nothing else to do here.
    }
    return () => {
      if (previous) Object.defineProperty(Document.prototype, "referrer", previous);
      else delete (document as { referrer?: string }).referrer;
    };
  }, [onHome]);

  // Stable for the lifetime of the page: reads the current origin and the
  // (possibly hidden) referrer at call time. Events for any non-home path, with
  // query or hash, or with a referrer that cannot be proven empty, are dropped.
  const beforeSend = useMemo(
    () => (event: AnalyticsEvent) =>
      homepageEvent(event, {
        currentOrigin: typeof location === "undefined" ? undefined : location.origin,
        referrer: typeof document === "undefined" ? undefined : document.referrer,
        withReferrer: true,
      }),
    [],
  );

  if (!onHome) return null;
  return <Analytics beforeSend={beforeSend} />;
}
