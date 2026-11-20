import type { NextRequest } from "next/server";
import { failureResponse, json, service } from "@/lib/api/route-kit";
import { withCalendar } from "@/lib/api/route-kit";
import { isTimeZone } from "@/lib/time-zone";

/**
 * Marks "opened" / "hung on the tree" for the bound receiver.
 *
 * The service rejects the write for a gift that has not unlocked yet, so a
 * crafted request cannot tick progress on a future gift.
 */
export const POST = withCalendar<{ id: string }>(async ({ id, calendarId }, request) => {
  const body = (await safeJson(request)) as {
    giftId?: unknown;
    opened?: unknown;
    hanging?: unknown;
    timeZone?: unknown;
  };
  const giftId = typeof body.giftId === "number" ? body.giftId : Number(body.giftId);
  if (!Number.isInteger(giftId)) return json({ error: "invalid-gift-id" }, 400);

  const timeZone = typeof body.timeZone === "string" && isTimeZone(body.timeZone)
    ? body.timeZone
    : "Asia/Taipei";

  const result = await service().markProgress(
    calendarId,
    id,
    giftId,
    {
      opened: body.opened === true ? true : undefined,
      hanging: body.hanging === true ? true : undefined,
    },
    timeZone,
  );
  if (!result.ok) return failureResponse(result.error);
  return json({ calendar: result.value });
});

async function safeJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    return ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
