type Bridge = {
  invoke(method: string, params: Record<string, string>, callback: (result: { err_msg: string }) => void): void;
};

export async function wechatCheckout(account: string | null | undefined, action: "start" | "check") {
  const bridge = (window as Window & { WeixinJSBridge?: Bridge }).WeixinJSBridge;
  if (action === "start" && !bridge) throw Error("WeChat required");
  const response = await fetch("/api/payment/wechat", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ account, action, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error("WeChat unavailable");
  const data = await response.json();
  if (data.available === true) return "available";
  if (action === "check") return "check";
  if (!bridge || !data.params) throw Error("No checkout");
  // The bridge can never unlock calendars. Even after an 'ok' the server checks WeChat.
  return new Promise<"check" | "cancel">((resolve, reject) => {
    const timer = window.setTimeout(() => resolve("check"), 60000);
    bridge.invoke("getBrandWCPayRequest", data.params, result => {
      window.clearTimeout(timer);
      if (result.err_msg === "get_brand_wcpay_request:cancel") resolve("cancel");
      else if (result.err_msg === "get_brand_wcpay_request:ok") resolve("check");
      else reject(Error("WeChat checkout failed"));
    });
  });
}
