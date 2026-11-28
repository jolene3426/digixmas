import { auth } from "@/auth";
import { getGift, isLocked } from "@/lib/gift-store";
import { getProgress } from "@/lib/progress";
import { isDbConfigured } from "@/lib/db";

// New submissions must use the registered, idempotent finalize endpoint.
export async function POST() {
  return Response.json({ error: "endpoint-retired" }, { status: 410, headers: { "Cache-Control": "no-store" } });
}

// 讀取：寄件人看全部，收件人看自己那一天與之前。
export async function GET(request: Request) {
  if (!isDbConfigured()) return Response.json({ error: "資料庫尚未設定。" }, { status: 503 });
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return Response.json({ error: "請先用 Google 登入。" }, { status: 401 });
  const code = new URL(request.url).searchParams.get("gift_code") ?? "";
  const gift = await getGift(code);
  if (!gift) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  if (gift.sender_email !== email && gift.recipient_email !== email) return Response.json({ error: "找不到這份禮物。" }, { status: 404 });
  return Response.json({ gift: { gift_code: gift.gift_code, recipient_name: gift.recipient_name, completed_at: gift.completed_at }, locked: isLocked(gift), progress: await getProgress(code) });
}
