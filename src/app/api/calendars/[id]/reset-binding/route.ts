import type { NextRequest } from "next/server";
import { failureResponse, json, service } from "@/lib/api/route-kit";
import { withCalendar } from "@/lib/api/route-kit";

/**
 * Sender-only: unbinds the receiver account.
 *
 * The seven gifts, their dates and the share token are kept; only the binding
 * and the receiver's opened/hanging progress are cleared.
 */
export const POST = withCalendar<{ id: string }>(async ({ id, calendarId }) => {
  const result = await service().resetReceiverBinding(calendarId, id);
  if (!result.ok) return failureResponse(result.error);
  return json({ calendar: result.value });
});

export type { NextRequest };
