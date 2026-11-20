import { failureResponse, json, service, withCalendar } from "@/lib/api/route-kit";

/** The sender's own view of a calendar: every gift, dates, share token. */
export const GET = withCalendar<{ id: string }>(async ({ id, calendarId }) => {
  const result = await service().readAsSender(calendarId, id);
  if (!result.ok) return failureResponse(result.error);
  return json({ calendar: result.value });
});
