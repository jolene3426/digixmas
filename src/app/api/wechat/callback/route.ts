import { connection } from "next/server";
import { cookies } from "next/headers";
import { signIn } from "@/auth";
import { loginConfig, returnPath, stateCookie } from "@/lib/wechat-login";

export async function GET(request: Request) {
  await connection();
  const config = loginConfig();
  if (!config) return new Response(null, { status: 404 });
  const jar = await cookies();
  const [state, path] = jar.get(stateCookie)?.value.split("|") ?? [];
  const params = new URL(request.url).searchParams;
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const failure = () => new Response("微信登入失敗，請返回原頁重試。 WeChat sign-in failed. Go back and try again.", { status: 400, headers });
  if (!state || state !== params.get("state") || !params.get("code")) return failure();
  try {
    await signIn("wechat", { code: params.get("code"), state, redirect: false, redirectTo: "/studio" });
    return new Response(null, { status: 303, headers: { ...headers, Location: config.origin + returnPath(path) } });
  } catch { return failure(); }
  finally { jar.set(stateCookie, "", { secure: true, httpOnly: true, path: "/", maxAge: 0 }); }
}
