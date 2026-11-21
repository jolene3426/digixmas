import { NextResponse } from "next/server";
import { failureResponse, json, service, withCalendar } from "@/lib/api/route-kit";

/**
 * Binds the calendar to the signed-in receiver account.
 *
 * Called when a recipient opens the share link and logs in. The share secret
 * proves they hold the link; the session proves which account to bind. If the
 * calendar is already bound to someone else, binding stays unchanged and the
 * caller must ask the sender for a reset.
 */
export const POST = withCalendar<{ id: string }>(async ({ id, calendarId }, request) => {
  const body = await request.json().catch(() => null);
  const linkToken = body?.linkToken;
  const timeZone = body?.timezone;
  if (typeof linkToken !== "string" || typeof timeZone !== "string") {
    return NextResponse.json({ error: "invalid-request" }, { status: 400 });
  }
  const result = await service().readAsReceiver(calendarId, id, timeZone, linkToken);
  if (!result.ok) return failureResponse(result.error);
  return json({ calendar: result.value });
});
