import { Suspense } from "react";
import { displayEnvironment } from "@/lib/display-environment";
import RequestLanguage from "../../request-language";
import GiftReceiver from "../../gift/[token]/receiver";
import "../../studio/studio.css";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RequestLanguage><GiftReceiver environment={displayEnvironment(process.env.VERCEL_ENV)} calendarId={id}/></RequestLanguage>;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<span aria-busy="true"/>}><Content params={params}/></Suspense>;
}
