import { sql, isDbConfigured } from "@/lib/db";
import { notification, verificationConfig } from "@/lib/wechat-pay";
import { settle } from "@/lib/wechat-store";
import type { SubmissionDatabase } from "@/lib/submission-store";

export async function POST(request: Request) {
  const config = verificationConfig();
  if (!config || !isDbConfigured()) return new Response(null, { status: 503 });
  let event;
  try {
    event = notification(config, request.headers, await request.text());
  } catch { return new Response(null, { status: 400 }); }
  try {
    if (event) await settle(sql() as unknown as SubmissionDatabase, config, event.data, event.refund);
    return new Response(null, { status: 204 });
  } catch {
    // Never acknowledge an uncommitted event. Do not log payloads or credentials.
    return new Response(null, { status: 500 });
  }
}
