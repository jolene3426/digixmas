import { NextResponse, type NextRequest } from "next/server";
import { viewerId } from "@/lib/api/route-kit";
import { getCalendarStore } from "@/lib/calendar-runtime";
import { digestOfShareToken } from "@/storage/content-hash";
import { isTimeZone } from "@/lib/time-zone";

/**
 * Resolves a share link to the calendar it belongs to.
 *
 * The receiver page needs the calendar id before it can call the calendar API,
 * but it must not be able to enumerate ids. The share token is the secret, so
 * this endpoint trades a valid token for the matching id and answers 404 for
 * everything else. It never returns calendar content.
 */
export async function GET(request: NextRequest) {
  const viewer = await viewerId(request);
  if (!viewer) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const token = request.nextUrl.searchParams.get("token") ?? "";
  const timeZone = request.nextUrl.searchParams.get("tz") ?? "";
  if (!token) return NextResponse.json({ error: "invalid-token" }, { status: 400 });

  const store = getCalendarStore();
  const calendarId = await store.findCalendarIdByDigest(digestOfShareToken(token, store.key));
  if (!calendarId) return NextResponse.json({ error: "not-found" }, { status: 404 });

  return NextResponse.json(
    {
      calendarId,
      // Only echo a usable zone back; the receiver view falls back to the
      // calendar's own zone when this is empty.
      timezone: isTimeZone(timeZone) ? timeZone : "",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
