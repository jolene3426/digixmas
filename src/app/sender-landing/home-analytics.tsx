"use client";

import { Analytics } from "@vercel/analytics/next";
import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { homepageEvent, isHomeAnalyticsPath, type AnalyticsEvent } from "../home-analytics";

// The script may survive soft navigation. Keep filtering every event.
export default function HomeAnalytics() {
  const pathname = usePathname();
  const onHome = isHomeAnalyticsPath(pathname);

  const beforeSend = useMemo(
    () => (event: AnalyticsEvent) =>
      typeof location === "undefined" || location.pathname !== "/"
        ? null
        : homepageEvent(event, {
            currentOrigin: location.origin,
            referrer: document.referrer,
          }),
    [],
  );

  if (!onHome) return null;
  return <Analytics beforeSend={beforeSend} />;
}
