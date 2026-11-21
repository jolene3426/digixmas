import { Suspense } from "react";
import GiftReceiver from "./receiver";
import "../../studio/studio.css";

async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GiftReceiver token={token}/>;
}
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<p>載入中…</p>}><Content params={params}/></Suspense>;
}
