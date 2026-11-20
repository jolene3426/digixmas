import { randomUUID } from "node:crypto";

type DemoCalendar = { recipient: string; gifts: { type: string; text: string; signature: string; photo?: string; caption?: string; frame?: number; dough?: string; recorded?: boolean; audio?: string }[] };
const state = globalThis as typeof globalThis & { demoCalendars?: Map<string, DemoCalendar> };
const calendars = state.demoCalendars ??= new Map();

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") return Response.json({ error: "測試儲存僅在本機開發模式提供。" }, { status: 403 });
  let data: DemoCalendar;
  try { data = await request.json(); } catch { return Response.json({ error: "資料格式錯誤" }, { status: 400 }); }
  if (!data || typeof data.recipient !== "string" || !data.recipient.trim() || data.recipient.length > 80 || !Array.isArray(data.gifts) || data.gifts.length !== 7 || data.gifts.some(g => !g || !["letter", "photo", "bear", "snow", "ginger"].includes(g.type) || typeof g.text !== "string" || g.text.length > 1000 || typeof g.signature !== "string" || g.signature.length > 100 || (g.photo !== undefined && (typeof g.photo !== "string" || g.photo.length > 500000 || !g.photo.startsWith("data:image/jpeg;base64,"))) || (g.caption !== undefined && (typeof g.caption !== "string" || g.caption.length > 100)) || (g.frame !== undefined && (!Number.isInteger(g.frame) || g.frame < 0 || g.frame > 3)) || (g.dough !== undefined && !["原味", "巧克力豆"].includes(g.dough)) || (g.recorded !== undefined && typeof g.recorded !== "boolean") || (g.audio !== undefined && (typeof g.audio !== "string" || g.audio.length > 1400000 || (g.audio !== "" && !/^data:audio\/(webm|ogg|mp4);base64,[A-Za-z0-9+/=]+$/.test(g.audio)))))) return Response.json({ error: "請填寫收件人及七份有效禮物。" }, { status: 400 });
  const id = randomUUID();
  calendars.set(id, data);
  return Response.json({ id });
}

export async function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") return Response.json({ error: "測試儲存僅在本機開發模式提供。" }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const data = calendars.get(id);
  return data ? Response.json(data, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "找不到測試日曆；伺服器重啟後資料會消失。" }, { status: 404 });
}
