import { failureResponse, json, service, withCalendar } from "@/lib/api/route-kit";

/** The bound recipient alone can view or change this calendar's email consent. */
export const GET = withCalendar(async ({ id, calendarId }, request) => {
  const timezone = new URL(request.url).searchParams.get("timezone") ?? "";
  const result = await service().reminderConsent(calendarId, id, timezone);
  return result.ok ? json({ consent: result.value, sendingEnabled: false }) : failureResponse(result.error);
});

export const PUT = withCalendar(async ({ id, calendarId }, request) => {
  const body = await request.json().catch(() => null);
  if (typeof body?.consent !== "boolean" || typeof body?.timezone !== "string") return json({ error: "invalid-body" }, 400);
  const result = await service().reminderConsent(calendarId, id, body.timezone, body.consent);
  return result.ok ? json({ consent: result.value, sendingEnabled: false }) : failureResponse(result.error);
});
