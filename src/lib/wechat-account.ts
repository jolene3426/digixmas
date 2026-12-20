// Existing storage keys are case-insensitive emails. This reserved namespace is
// never a delivery address, a Google account or a client-supplied identifier.
export function isWechatAccount(value: unknown): value is `wx-${string}@wechat.invalid` {
  return typeof value === "string" && /^wx-[a-f0-9]{56}@wechat\.invalid$/i.test(value);
}

export function accountLabel(value: string) {
  return isWechatAccount(value) ? `WeChat · ${value.slice(3, 9).toUpperCase()}` : value;
}
