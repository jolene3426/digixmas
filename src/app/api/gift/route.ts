import { auth } from "@/auth";
import { createCalendar, getGift, isLocked } from "@/lib/gift-store";
import { getProgress } from "@/lib/progress";
import { isDbConfigured } from "@/lib/db";

// 建立日曆：寄件人登入後送出七天內容，完成即鎖定。
export async function POST(request: Request) {
  if (!isDbConfigured()) return Response.json({ error: "資料庫尚未設定。" }, { status: 503 });
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return Response.json({ error: "請先用 Google 登入。" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const days = body?.days;
  if (!body?.recipientName?.trim() || !Array.isArray(days) || days.length !== 7) {
    return Response.json({ error: "請填寫收件人及七份禮物。" }, { status: 400 });
  }
  const code = await createCalendar({
    senderEmail: email,
    senderName: session.user?.name ?? undefined,
    recipientName: body.recipientName.trim(),
    days: days.map((d: { type: string; style?: string; text?: string; mediaUrl?: string }, i: number) => ({
      day: i + 1, type: d.type, style: d.style, text: d.text, mediaUrl: d.mediaUrl,
    })),
  });
  return Response.json({ gift_code: code, url: `/gift/${code}` });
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
