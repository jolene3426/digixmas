import { Suspense } from "react";
import { isDbConfigured, sql } from "@/lib/db";
import { unclaimedInviteSender } from "@/lib/invite-store";
import type { SubmissionDatabase } from "@/lib/submission-store";
import { displayEnvironment } from "@/lib/display-environment";
import GiftReceiver from "./receiver";
import "../../studio/studio.css";

async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sender = isDbConfigured()
    ? await unclaimedInviteSender(sql() as unknown as SubmissionDatabase, token, process.env.LEGACY_SHARE_SECRET).catch(() => null)
    : null;
  return <GiftReceiver sender={sender} environment={displayEnvironment(process.env.VERCEL_ENV)} token={token}/>;
}
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<span aria-busy="true"/>}><Content params={params}/></Suspense>;
}
