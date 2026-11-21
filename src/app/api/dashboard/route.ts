import type { NextRequest } from "next/server";
import { json, service, viewerId } from "@/lib/api/route-kit";

/** Only summaries belonging to the signed-in account are returned. */
export async function GET(request: NextRequest) {
  const id = await viewerId(request);
  if (!id) return json({ error: "unauthenticated" }, 401);
  const timezone = new URL(request.url).searchParams.get("timezone") ?? "";
  const [sent, received] = await Promise.all([
    service().listForSender(id),
    service().listForReceiver(id, timezone),
  ]);
  return json({
    sent: sent.map(({ id, status, recipientName, shareKey }) => ({ id, status, recipientName, shareKey })),
    received,
  });
}
