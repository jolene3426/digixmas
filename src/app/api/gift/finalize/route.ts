import { auth } from "@/auth";
import { isDbConfigured, sql } from "@/lib/db";
import { finalizeSubmission, type SubmissionDatabase } from "@/lib/submission-store";
import { dispatchReminder } from "@/lib/reminder-dispatch";
import { configuredReminderProvider } from "@/lib/reminder-provider-config";

export async function POST(request: Request) {
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!isDbConfigured()) return reply({ error: "database-unavailable" }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: "unauthenticated" }, 401);
  const secret = process.env.AUTH_SECRET?.trim();
  const configured = process.env.APP_ORIGIN?.trim();
  let origin: URL;
  try {
    if (!secret || !configured) throw new Error("missing configuration");
    origin = new URL(configured);
    if (origin.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))) throw new Error("invalid origin");
    if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("invalid origin");
  } catch { return reply({ error: "configuration-unavailable" }, 503); }
  const body = await request.json().catch(() => null);
  const result = await finalizeSubmission(sql() as unknown as SubmissionDatabase, email, body, secret);
  if (result.status !== 201) return reply(result, result.status);
  try {
    const provider = configuredReminderProvider(process.env);
    if (provider) await dispatchReminder(sql() as unknown as SubmissionDatabase, result.giftCode, 'sender_done', 0, new Date(), provider);
  } catch { /* The calendar remains committed; the queued confirmation can be handled later. */ }
  return reply({ calendarId: result.giftCode, publicKey: result.giftCode, shareUrl: new URL(`/gift/${encodeURIComponent(result.giftCode)}`, origin.origin).toString() }, 201);
}
