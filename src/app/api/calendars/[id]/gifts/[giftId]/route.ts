import type { NextRequest } from "next/server";
import { failureResponse, json, service } from "@/lib/api/route-kit";
import { withCalendar } from "@/lib/api/route-kit";
import { localDate } from "@/lib/time-zone";
import type { GiftContent } from "@/storage/types";

/**
 * Replaces one gift's body (title, text, photo / audio media id).
 *
 * The client sends the version it last read; the service refuses a stale write
 * so two open tabs cannot silently overwrite each other.
 */
export const PUT = withCalendar<{ id: string; giftId: string }>(
  async ({ id, calendarId }, request, params) => {
    const giftId = Number(params.giftId);
    if (!Number.isInteger(giftId) || giftId < 1 || giftId > 7) {
      return json({ error: "invalid-gift-id" }, 400);
    }

    const body = (await safeJson(request)) as { content?: unknown; version?: unknown };
    if (!isGiftContent(body.content)) return json({ error: "invalid-body" }, 400);
    const version = typeof body.version === "string" ? body.version : "";

    const result = await service().saveGifts(calendarId, id, [
      { id: giftId, content: { version, content: body.content }, ifVersion: version },
    ]);
    if (!result.ok) return failureResponse(result.error);
    const saved = result.value.slots.find((slot) => slot.id === giftId);
    return json({ gift: saved, today: localDate(new Date(), result.value.timezone) });
  },
);

function isGiftContent(value: unknown): value is GiftContent {
  return typeof value === "object" && value !== null && "title" in value;
}

async function safeJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    return ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
