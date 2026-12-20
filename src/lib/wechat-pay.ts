import "server-only";
import { createDecipheriv, createPrivateKey, createPublicKey, randomBytes, sign, verify } from "node:crypto";
import { isBillingEnabled } from "./billing";
import { loginConfig } from "./wechat-login";

export const priceFen = 990;
type Environment = Record<string, string | undefined>;
const nonce = () => randomBytes(16).toString("hex");
const timestamp = () => Math.floor(Date.now() / 1000).toString();

// Refunds and late payment notifications must still work when checkout is off.
export function verificationConfig(env: Environment = process.env) {
  const { WECHAT_APP_ID: appId, WECHAT_MCH_ID: merchant, WECHAT_API_V3_KEY: key,
    WECHAT_PUBLIC_KEY_ID: keyId, WECHAT_PUBLIC_KEY: pem } = env;
  if (!appId || !merchant || !key || Buffer.byteLength(key) !== 32 || !keyId?.startsWith("PUB_KEY_ID_") || !pem) return null;
  try {
    const publicKey = createPublicKey(pem.replace(/\\n/g, "\n"));
    if (publicKey.asymmetricKeyType !== "rsa") return null;
    return { appId, merchant, key, keyId, publicKey };
  } catch { return null; }
}

export function checkoutConfig(env: Environment = process.env) {
  if (!isBillingEnabled(env) || env.WECHAT_PAY_ENABLED !== "true") return null;
  const config = verificationConfig(env);
  const login = loginConfig(env);
  const { WECHAT_MCH_SERIAL: serial, WECHAT_MCH_PRIVATE_KEY: pem } = env;
  if (!config || !login || !serial || !pem) return null;
  try {
    const privateKey = createPrivateKey(pem.replace(/\\n/g, "\n"));
    if (privateKey.asymmetricKeyType !== "rsa") return null;
    return { ...config, origin: login.origin, privateKey, serial };
  } catch { return null; }
}

export type Verifier = NonNullable<ReturnType<typeof verificationConfig>>;
export type Merchant = NonNullable<ReturnType<typeof checkoutConfig>>;

export function signedJson(config: Verifier, headers: Headers, raw: string) {
  const time = headers.get("Wechatpay-Timestamp");
  const salt = headers.get("Wechatpay-Nonce");
  const signature = headers.get("Wechatpay-Signature");
  if (!time || !/^\d+$/.test(time) || Math.abs(Date.now()/1000 - Number(time)) > 300 ||
      !salt || !signature || headers.get("Wechatpay-Serial") !== config.keyId ||
      !verify("RSA-SHA256", Buffer.from(`${time}\n${salt}\n${raw}\n`), config.publicKey, Buffer.from(signature, "base64"))) {
    throw Error("Invalid WeChat signature");
  }
  return raw ? JSON.parse(raw) : null;
}

export function notification(config: Verifier, headers: Headers, raw: string) {
  const { event_type: type, resource: data } = signedJson(config, headers, raw);
  if (type !== "TRANSACTION.SUCCESS" && type !== "REFUND.SUCCESS") return null;
  if (data?.algorithm !== "AEAD_AES_256_GCM" || Buffer.byteLength(data.nonce) !== 12) throw Error("Bad envelope");
  const encrypted = Buffer.from(data.ciphertext, "base64");
  const cipher = createDecipheriv("aes-256-gcm", Buffer.from(config.key), Buffer.from(data.nonce));
  cipher.setAuthTag(encrypted.subarray(-16));
  cipher.setAAD(Buffer.from(data.associated_data ?? ""));
  const rawData = Buffer.concat([cipher.update(encrypted.subarray(0,-16)), cipher.final()]);
  return { refund: type === "REFUND.SUCCESS", data: JSON.parse(rawData.toString("utf8")) };
}

function signature(config: Merchant, fields: string[]) {
  return sign("RSA-SHA256", Buffer.from(fields.join("\n") + "\n"), config.privateKey).toString("base64");
}

export async function merchantRequest(config: Merchant, path: string, payload?: object) {
  const method = payload ? "POST" : "GET";
  const body = payload ? JSON.stringify(payload) : "";
  const time = timestamp(), salt = nonce();
  const proof = signature(config, [method, path, time, salt, body]);
  const response = await fetch("https://api.mch.weixin.qq.com" + path, {
    method, body: body || undefined, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: {
      "Wechatpay-Serial": config.keyId, Accept: "application/json", "Content-Type": "application/json", "User-Agent": "DigiXmas/1",
      Authorization: `WECHATPAY2-SHA256-RSA2048 mchid="${config.merchant}",nonce_str="${salt}",timestamp="${time}",serial_no="${config.serial}",signature="${proof}"`,
    },
  });
  const raw = await response.text();
  const result = signedJson(config, response.headers, raw);
  if (response.status === 404 && method === "GET" && result.code === "ORDER_NOT_EXIST") return null;
  if (!response.ok) throw Error("WeChat unavailable");
  return result;
}

export function bridgeParams(config: Merchant, prepay: string) {
  const timeStamp = timestamp(), nonceStr = nonce(), pkg = "prepay_id=" + prepay;
  return { appId: config.appId, timeStamp, nonceStr, package: pkg, signType: "RSA",
    paySign: signature(config, [config.appId, timeStamp, nonceStr, pkg]) };
}
