import { NextRequest, NextResponse } from "next/server";
import { getCalendarService } from "@/lib/calendar-runtime";
import { viewerId } from "@/lib/api/route-kit";
import type { CalendarErrorCode } from "@/storage/calendar-service";

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "audio/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
]);

/**
 * Uploads a photo or recording into private storage.
 *
 * The bytes only ever reach a browser through `/api/media/[id]`, which
 * re-checks that the caller may see the gift — no public URL is minted, so an
 * unopened gift's media cannot be fetched by guessing a link.
 */
export async function POST(request: NextRequest) {
  const id = await viewerId();
  if (!id) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "invalid-body" }, { status: 400 });

  const calendarId = String(form.get("calendarId") ?? "");
  const kind = String(form.get("kind") ?? "");
  const file = form.get("file");
  if (!calendarId) return NextResponse.json({ error: "invalid-body" }, { status: 400 });
  if (kind !== "photo" && kind !== "audio") {
    return NextResponse.json({ error: "invalid-kind" }, { status: 400 });
  }
  if (!(file instanceof File)) return NextResponse.json({ error: "invalid-body" }, { status: 400 });
  const maxBytes = (kind === "photo" ? 10 : 1) * 1024 * 1024;
  if (!file.size || file.size > maxBytes) return NextResponse.json({ error: "too-large" }, { status: 413 });

  const mimeType = file.type || (kind === "photo" ? "image/jpeg" : "audio/webm");
  if (!ALLOWED.has(mimeType) || !mimeType.startsWith(kind === "photo" ? "image/" : "audio/")) {
    return NextResponse.json({ error: "unsupported-type" }, { status: 415 });
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mediaId = await getCalendarService().storeMedia({
      calendarId,
      senderId: id,
      kind,
      mimeType,
      bytes,
    });
    return NextResponse.json({ mediaId, mimeType }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (isCalendarError(error)) {
      const status = error.code === "not-owner" || error.code === "locked" ? 403 : 404;
      return NextResponse.json({ error: error.code }, { status });
    }
    throw error;
  }
}

function isCalendarError(error: unknown): error is { code: CalendarErrorCode } {
  return typeof error === "object" && error !== null && "code" in error;
}
