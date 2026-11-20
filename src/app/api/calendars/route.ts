import { failureResponse, json, service, viewerId } from "@/lib/api/route-kit";
import type { NextRequest } from "next/server";
import { isTimeZone } from "@/lib/time-zone";

/** The signed-in sender's own calendars. */
export async function GET() {
  const id = await viewerId();
  if (!id) return json({ error: "unauthenticated" }, 401);
  const calendars = await service().listForSender(id);
  return json({ calendars });
}

/** Creates an empty seven-gift calendar owned by the signed-in account. */
export async function POST(request: NextRequest) {
  const id = await viewerId();
  if (!id) return json({ error: "unauthenticated" }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    body = {};
  }
  const timezone = typeof body.timezone === "string" ? body.timezone : "Asia/Taipei";
  if (!isTimeZone(timezone)) return json({ error: "invalid-timezone" }, 400);

  try {
    const calendar = await service().createCalendar({ senderId: id, timezone });
    return json({ calendar }, 201);
  } catch (error) {
    if (isCalendarError(error)) return failureResponse({ reason: "not-found" });
    throw error;
  }
}

function isCalendarError(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error;
}
