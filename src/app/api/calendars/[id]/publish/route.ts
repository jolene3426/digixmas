import { failureResponse, json, service, withCalendar } from "@/lib/api/route-kit";

/**
 * Publishes a finished calendar and returns its share link.
 *
 * The plaintext share secret is minted here and returned exactly once; only
 * its digest is stored, so it cannot be re-read from the database later.
 */
export const POST = withCalendar(async ({ id, calendarId }, request) => {
  const body = await request.json().catch(() => null);
  const recipientName = typeof body?.recipientName === "string" ? body.recipientName : "";
  const result = await service().publish(calendarId, id, recipientName);
  if (!result.ok) return failureResponse(result.error);
  const shareSecret = result.value.shareKey;
  return json({
    ok: true,
    calendar: { id: result.value.id, status: result.value.status, slots: result.value.slots },
    publicKey: shareSecret,
    shareUrl: new URL(`/gift/${shareSecret}`, process.env.APP_ORIGIN ?? request.url).toString(),
  });
});
