import { Suspense } from "react";
import { connection } from "next/server";
import { auth, signOut } from "@/auth";
import GoogleEntry from "./google-entry";
import Studio from "./studio";
import { displayEnvironment } from "@/lib/display-environment";
import "./studio.css";

async function Account() {
  const session = await auth();
  return session?.user ? <div><p><span className="zh-only">已登入：</span><span className="en-only">Signed in: </span>{session.user.email}</p><form action={async()=>{"use server"; await signOut({redirectTo:"/studio"});}}><button className="secondary"><span className="zh-only">登出</span><span className="en-only">Sign out</span></button></form></div> : <GoogleEntry />;
}
async function RequestStudio() {
  await connection();
  const session = await auth();
  return <Studio environment={displayEnvironment(process.env.VERCEL_ENV)} signedIn={Boolean(session?.user)} account={<Suspense fallback={<p><span className="zh-only">正在確認登入狀態…</span><span className="en-only">Checking sign-in…</span></p>}><Account /></Suspense>} />;
}
export default function Page() { return <Suspense fallback={<p>載入中…</p>}><RequestStudio /></Suspense>; }
