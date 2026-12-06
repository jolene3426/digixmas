import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { saveFeedback } from '@/lib/feedback';
import type { SubmissionDatabase } from '@/lib/submission-store';

export async function POST(request: Request) {
  const email = (await auth())?.user?.email;
  if (!email) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!isDbConfigured()) return Response.json({ error: 'unavailable' }, { status: 503 });
  const input = await request.json().catch(() => null);
  try {
    if (!await saveFeedback(sql() as unknown as SubmissionDatabase, email, input)) {
      return Response.json({ error: 'invalid-feedback' }, { status: 400 });
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: 'save-failed' }, { status: 503 });
  }
}
