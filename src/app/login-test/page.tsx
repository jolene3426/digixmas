import { auth, signIn, signOut } from "@/auth";
import { Suspense } from "react";

export default function LoginTest() {
  return <Suspense fallback={<p>載入中…</p>}><LoginStatus /></Suspense>;
}

async function LoginStatus() {
  const session = await auth();
  return (
    <main style={{ padding: "3rem", fontFamily: "sans-serif" }}>
      <h1>Google 登入測試</h1>
      {session?.user ? (
        <>
          <p>已登入：{session.user.email}</p>
          <form action={async () => { "use server"; await signOut({ redirectTo: "/login-test" }); }}>
            <button type="submit">登出</button>
          </form>
        </>
      ) : (
        <form action={async () => { "use server"; await signIn("google", { redirectTo: "/login-test" }); }}>
          <button type="submit">使用 Google 登入</button>
        </form>
      )}
    </main>
  );
}
