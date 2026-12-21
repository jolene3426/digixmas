import { isWechatAccount } from "@/lib/wechat-account";
import { checkoutConfig } from "@/lib/wechat-pay";
import type { Viewport } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { auth, signOut } from "@/auth";
import { redirect } from "next/navigation";
import RequestLanguage from "../request-language";
import Studio from "./studio";
import { isBillingEnabled } from "@/lib/billing";
import { displayEnvironment } from "@/lib/display-environment";
import "./studio.css";

export const viewport: Viewport = { viewportFit: "cover" };

async function returnToLanding() {
  "use server";
  await signOut({ redirectTo: "/" });
}

async function RequestStudio({ searchParams }: Pick<PageProps<"/studio">, "searchParams">) {
  await connection();
  const session = await auth();
  const user = session?.user;
  if (!user) redirect("/");
  const wechat = isWechatAccount(user.email);
  return (
    <RequestLanguage>
      <Studio environment={displayEnvironment(process.env.VERCEL_ENV)} signedIn
        wechat={wechat} wechatPayReady={wechat && Boolean(checkoutConfig())}
        billingEnabled={isBillingEnabled()} startCreation={(await searchParams).create === "1"}
        accountEmail={user.email}
        signOutControl={(
          <form action={returnToLanding}>
            <button type="submit" className="secondary">
              <span className="zh-only">登出</span><span className="en-only">Sign out</span>
            </button>
          </form>
        )}
      />
    </RequestLanguage>
  );
}

export default function Page({ searchParams }: PageProps<"/studio">) {
  return <Suspense fallback={<p>載入中…</p>}><RequestStudio searchParams={searchParams} /></Suspense>;
}
