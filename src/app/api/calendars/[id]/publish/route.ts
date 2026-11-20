import { failureResponse, json, service, withCalendar } from "@/lib/api/route-kit";

/**
 * Publishes a finished calendar and returns its share link.
 *
 * The plaintext share secret is only ever produced once, in this response.
 * Re-publishing a calendar that already has a share digest does not mint a new
 * one, so an existing link keeps working after a recipient reset.
 */
export const POST = withCalendar<{ id: string }>(async (ctx) => {
  const result = await service().publish(ctx.calendarId, ctx.id);
  if (result.ok === false) return failureResponse(result.error);
  const view = result.value as { shareKey?: string } | undefined;
  return json({ token: view?.shareKey ?? "", calendar: view });
});
