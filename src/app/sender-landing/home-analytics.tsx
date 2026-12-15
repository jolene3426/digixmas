"use client";

import { Analytics } from "@vercel/analytics/next";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { homepageEvent, isHomeAnalyticsPath } from "../home-analytics";

// Mounted inside the sender landing page only. Even if the component lingers
// while Next navigates away from "/", it stops rendering <Analytics /> on any
// other pathname so no further pageview can be queued.
export default function HomeAnalytics() {
  const pathname = usePathname();
  const onHome = isHomeAnalyticsPath(pathname);
  useEffect(() => {
    if (!onHome) return;
    // The Vercel script records document.referrer by default. On a soft
    // navigation from a receiver gift link, that referrer would carry the
    // gift token to analytics. Blank the document-level value for this page
    // only while we are on the public home page.
    const previous = Object.getOwnPropertyDescriptor(Document.prototype, "referrer");
    try {
      Object.defineProperty(document, "referrer", { configurable: true, get: () => "" });
    } catch {
      // Not patchable in this browser; the event filter still sends only "/".
    }
    return () => {
      if (previous) Object.defineProperty(document, "referrer", previous);
      else delete (document as { referrer?: string }).referrer;
    };
  }, [onHome]);
  if (!onHome) return null;
  return <Analytics beforeSend={homepageEvent} />;
}
