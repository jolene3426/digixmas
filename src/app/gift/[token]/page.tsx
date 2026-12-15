import { Suspense } from "react";
import { isDbConfigured, sql } from "@/lib/db";
import { unclaimedInviteGreeting } from "@/lib/invite-store";
import type { SubmissionDatabase } from "@/lib/submission-store";
import { displayEnvironment } from "@/lib/display-environment";
import { sharingMetadata } from "@/lib/sharing-metadata";
import RequestLanguage from "../../request-language";
import GiftReceiver from "./receiver";
import "../../studio/studio.css";

export async function generateMetadata({ params, searchParams }: PageProps<"/gift/[token]">) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  return sharingMetadata(`/gift/${encodeURIComponent(token)}`, query.previewLang);
}

async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const greeting = isDbConfigured()
    ? await unclaimedInviteGreeting(sql() as unknown as SubmissionDatabase, token, process.env.LEGACY_SHARE_SECRET).catch(() => null)
    : null;
  return <RequestLanguage><GiftReceiver sender={greeting?.sender} startEarly={greeting?.startEarly ?? false} environment={displayEnvironment(process.env.VERCEL_ENV)} token={token}/></RequestLanguage>;
}
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<span aria-busy="true"/>}><Content params={params}/></Suspense>;
}
