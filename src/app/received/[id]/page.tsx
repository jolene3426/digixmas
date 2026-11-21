import { Suspense } from "react";
import GiftReceiver from "../../gift/[token]/receiver";
import "../../studio/studio.css";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GiftReceiver calendarId={id}/>;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<p>載入中…</p>}><Content params={params}/></Suspense>;
}
