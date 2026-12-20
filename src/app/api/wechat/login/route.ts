import { cookies } from "next/headers";
import { authorizeUrl, loginConfig, returnPath, stateCookie } from "@/lib/wechat-login";

const reply = (value: object, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });

export function GET(request: Request) {
  return reply({ available: Boolean(loginConfig() && /MicroMessenger/i.test(request.headers.get("user-agent") ?? "")) });
}

export async function POST(request: Request) {
  const config = loginConfig();
  if (!config) return reply({}, 404);
  if (request.headers.get("origin") !== config.origin) return reply({}, 403);
  const body = await request.json().catch(() => null);
  const { state, url } = authorizeUrl(config);
  (await cookies()).set(stateCookie, state + "|" + returnPath(body?.returnTo), {
    httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/",
  });
  return reply({ url });
}
