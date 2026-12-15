"use client";

import { Analytics } from "@vercel/analytics/next";
import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { homepageEvent, isHomeAnalyticsPath, type AnalyticsEvent } from "../home-analytics";

// The script may survive soft navigation. Keep filtering every event.
export default function HomeAnalytics() {
  const pathname = usePathname();
  const onHome = isHomeAnalyticsPath(pathname);

  // Read the browser's unmodified referrer for every event, including soft navigation.
  const beforeSend = useMemo(
    () => (event: AnalyticsEvent) =>
      typeof location === "undefined" || location.pathname !== "/" || location.search || location.hash ? null :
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
