import { NextRequest, NextResponse } from "next/server";
import { getCalendarService } from "@/lib/calendar-runtime";
import { viewerId } from "@/lib/api/route-kit";
import { isTimeZone } from "@/lib/time-zone";

/**
 * Serves a photo or recording, gated on the caller's right to see the gift.
 *
 * A receiver additionally needs the gift to be unlocked, so a locked gift's
 * media is a 404 even for the bound account that knows the media id.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await viewerId();
  if (!viewer) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const mediaId = (await context.params).id;
  const { searchParams } = new URL(request.url);
  const role = searchParams.get("role") === "receiver" ? "receiver" : "sender";
  const requestedZone = searchParams.get("timeZone") ?? "";
  const timeZone = isTimeZone(requestedZone) ? requestedZone : "";
  if (!mediaId) return NextResponse.json({ error: "not-found" }, { status: 404 });

  const result = await getCalendarService().readMedia(mediaId, { id: viewer, role }, timeZone);
  if (!result.ok) {
    const status =
      result.error.reason === "not-owner" ? 403 : result.error.reason === "not-authenticated" ? 401 : 404;
    return NextResponse.json({ error: result.error.reason }, { status });
  }

  const bytes = result.value.bytes;
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": result.value.mimeType,
      "content-length": String(bytes.byteLength),
      "cache-control": "private, no-store",
      // Discourage the browser from persisting a locked gift's media.
      "content-disposition": "inline",
    },
  });
}
