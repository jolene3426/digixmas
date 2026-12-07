import { Suspense } from "react";
import { isDbConfigured, sql } from "@/lib/db";
import { readPromoStatus, type PromoStatus } from "@/lib/promo-store";
import type { SubmissionDatabase } from "@/lib/submission-store";
import { displayEnvironment } from "@/lib/display-environment";
import PromoLanding from "./promo-landing";
import "../../studio/studio.css";

// The link state is shown before sign-in, so the page is rendered per request
// and never prerendered or cached with a token in it.
async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // A transient database failure must not look like a bad link; keep them apart
  // so the visitor is invited to retry instead of being told the URL is wrong.
  let status: PromoStatus = { state: "unavailable", bonusCalendars: null };
  if (isDbConfigured()) {
    try { status = await readPromoStatus(sql() as unknown as SubmissionDatabase, token, null, new Date()); }
    catch (error) {
      console.error("Promo status lookup failed:", error instanceof Error ? error.message : "unknown");
      status = { state: "unavailable", bonusCalendars: null };
    }
  }
  return <PromoLanding token={token} initial={status}
    environment={displayEnvironment(process.env.VERCEL_ENV)} />;
}

export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<span aria-busy="true" />}><Content params={params} /></Suspense>;
}
