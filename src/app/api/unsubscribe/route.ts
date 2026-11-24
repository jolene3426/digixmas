import { getGift } from "@/lib/gift-store";
import { unsubscribe } from "@/lib/recipient-settings";
import { verifyUnsubscribe } from "@/lib/unsubscribe-token";

/**
 * 取消訂閱。網址只帶 gift_code 與簽章 token，不含 email。
 * GET 給人點的連結：顯示確認結果並直接取消（信裡只放得到這個連結，不能要求再點一次表單）。
 * POST 給信箱服務的 One-Click（List-Unsubscribe-Post）用。
 */
const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>` +
      `<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1.2rem;line-height:1.7">` +
      `<h1 style="font-size:1.25rem">${title}</h1><p>${body}</p></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );

async function cancel(request: Request): Promise<{ ok: boolean; status: number; message: string }> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const token = url.searchParams.get("token") ?? "";
  if (!verifyUnsubscribe(code, token)) return { ok: false, status: 400, message: "這個取消連結無效或已過期。" };
  if (!(await getGift(code))) return { ok: false, status: 404, message: "找不到這份禮物。" };
  await unsubscribe(code);
  return { ok: true, status: 200, message: "已取消提醒信。這份禮物還是可以照原本的方式打開，我們不會再寄提醒信給你。" };
}

export async function GET(request: Request) {
  const r = await cancel(request);
  return page(r.ok ? "已取消提醒信" : "取消失敗", r.message, r.ok ? 200 : r.status);
}

export async function POST(request: Request) {
  const r = await cancel(request);
  return Response.json({ ok: r.ok, message: r.message }, { status: r.ok ? 202 : r.status });
}
