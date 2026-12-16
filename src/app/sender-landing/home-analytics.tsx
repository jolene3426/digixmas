"use client";

import { Analytics } from "@vercel/analytics/next";
import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { homepageEvent, isHomeAnalyticsPath, type AnalyticsEvent } from "../home-analytics";

// The script may survive soft navigation. Keep filtering every event.
export default function HomeAnalytics() {
  const pathname = usePathname();
  const onHome = isHomeAnalyticsPath(pathname);

  // Only the pathname decides eligibility: a home pageview carrying a query
  // string, a hash or a cross-site referrer is still a home pageview and is
  // sent as `${origin}/` (the filter strips query, hash and path).
  const beforeSend = useMemo(
    () => (event: AnalyticsEvent) =>
      typeof location === "undefined" || location.pathname !== "/"
        ? null
        : homepageEvent(event, { currentOrigin: location.origin }),
    [],
  );

  if (!onHome) return null;
  return <Analytics beforeSend={beforeSend} />;
}
