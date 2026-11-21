import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { auth } from "@/auth";
import { signInWithTestIdentity } from "@/lib/test-auth-actions";
import { isTestAuthEnabled } from "@/lib/test-auth";

/** Dev-only sign-in page used by the automated connectivity test. */
export default function LoginTestPage() {
  return (
    <Suspense fallback={null}>
      <LoginTestForm />
    </Suspense>
  );
}

async function LoginTestForm() {
  await connection();
  if (!isTestAuthEnabled()) notFound();
  const session = await auth();
  if (session?.user?.id) redirect("/studio");

  return (
    <main style={{ padding: 32, fontFamily: "system-ui", lineHeight: 1.6 }}>
      <h1>測試用登入</h1>
      <p>這是隔離的本機假帳號，請只填寫測試資料；正式網站不會出現此入口。</p>
      <form action={signInWithTestIdentity}>
        <label>
          <span>帳號 id</span>
          <input name="userId" defaultValue="test-viewer-a" style={{ display: "block", margin: "6px 0 16px" }} />
        </label>
        <button type="submit">用這個身分登入</button>
      </form>
      <p style={{ marginTop: 24 }}>
        <Link href="/studio">回工作室</Link>
      </p>
    </main>
  );
}
