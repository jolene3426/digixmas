import { Suspense } from "react";
import Receiver from "./receiver";
import "../../studio/studio.css";
async function Content({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Receiver id={id}/>; }
export default function Page({ params }: { params: Promise<{ id: string }> }) { return <Suspense fallback={<p>載入中…</p>}><Content params={params}/></Suspense>; }
