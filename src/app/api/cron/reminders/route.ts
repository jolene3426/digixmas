// Keep the legacy sender disabled until its schedule, consent and deduplication are verified.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "未授權。" }, { status: 401 });
  }
  return Response.json({ error: "reminders-not-ready" }, { status: 503 });
}
