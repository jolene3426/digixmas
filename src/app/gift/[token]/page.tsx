import { Suspense } from "react";
import { displayEnvironment } from "@/lib/display-environment";
import GiftReceiver from "./receiver";
import "../../studio/studio.css";

async function Content({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <GiftReceiver environment={displayEnvironment(process.env.VERCEL_ENV)} token={token}/>;
}
export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<span aria-busy="true"/>}><Content params={params}/></Suspense>;
}
