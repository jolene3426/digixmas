import type { NextRequest } from "next/server";
import { json, viewerId } from "@/lib/api/route-kit";
import { getCalendarStore } from "@/lib/calendar-runtime";

export async function GET(request: NextRequest) {
  const id = await viewerId(request);
  if (!id) return json({ error: "unauthenticated" }, 401);
  return json({ name: await getCalendarStore().getProfile(id) });
}

export async function POST(request: NextRequest) {
  const id = await viewerId(request);
  if (!id) return json({ error: "unauthenticated" }, 401);
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || Array.from(name).length > 80) return json({ error: "invalid-name" }, 400);
  return json({ name: await getCalendarStore().createProfile(id, name) });
}
