import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const stateCookie = "__Host-digixmas-wx";
export function loginConfig(env: Record<string, string | undefined> = process.env) {
  const { APP_ORIGIN: origin, WECHAT_APP_ID: appId, WECHAT_APP_SECRET: secret } = env;
  if (env.WECHAT_LOGIN_ENABLED !== "true" || !origin || !appId || !secret) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.origin !== origin.replace(/\/$/, "")) return null;
    return { origin: url.origin, appId, secret };
  } catch { return null; }
}
type Login = NonNullable<ReturnType<typeof loginConfig>>;

export function wechatAccount(appId: string, openid: unknown) {
  if (typeof openid !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(openid)) throw Error("Invalid WeChat identity");
  const digest = createHash("sha224").update(JSON.stringify([appId, openid])).digest("hex");
  return `wx-${digest}@wechat.invalid`;
}

export function returnPath(path: unknown) {
  return typeof path === "string" && /^(?:\/studio(?:\?create=1)?|\/(?:gift|promo)\/[a-zA-Z0-9_-]{1,512})$/.test(path)
    ? path : "/studio";
}

export function authorizeUrl(config: Login) {
  const state = randomBytes(24).toString("hex");
  const params = new URLSearchParams({
    appid: config.appId, redirect_uri: config.origin + "/api/wechat/callback",
    response_type: "code", scope: "snsapi_base", state,
  });
  return { state, url: "https://open.weixin.qq.com/connect/oauth2/authorize?" + params + "#wechat_redirect" };
}

// Only exchange a single-use code after checking the browser-bound OAuth state.
// No nickname, contacts, profile photo or refresh token needed.
export async function exchange(config: Login, code: unknown, state: unknown, cookie?: string) {
  if (typeof state !== "string" || !/^[a-f0-9]{48}$/.test(state) || state !== cookie?.split("|")[0] ||
      typeof code !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(code)) return null;
  try {
    const params = new URLSearchParams({ appid: config.appId, secret: config.secret, code, grant_type: "authorization_code" });
    const response = await fetch("https://api.weixin.qq.com/sns/oauth2/access_token?" + params, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const result = await response.json();
    if (result.errcode || !result.access_token) return null;
    return { id: result.openid as string, email: wechatAccount(config.appId, result.openid) };
  } catch { return null; }
}
