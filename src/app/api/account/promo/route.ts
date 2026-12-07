import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { readQuota, redeemPromoCode } from '@/lib/promo-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request) {
  if (!isDbConfigured()) return reply({ error: 'database-unavailable' }, 503);
  const email = (await auth())?.user?.email;
  if (!email) return reply({ error: 'unauthenticated' }, 401);
  const body = await request.json().catch(() => null);
  const token = typeof body?.code === 'string' ? body.code.trim() : '';
  if (!token || token.length > 64) return reply({ error: 'invalid-body' }, 400);
  const db = sql() as unknown as SubmissionDatabase;
  const result = await redeemPromoCode(db, email, token, new Date());
  const quota = await readQuota(db, email);
  if (result.outcome !== 'claimed') {
    // Same shape for every failure: the message never reveals whether a token exists.
    const messages: Record<string, string> = {
      invalid: '這組邀請碼無效，請確認有沒有打錯。',
      expired: '這組邀請碼已經過期了。',
      'already-claimed': '這組邀請碼已經被使用過了。',
    };
    return reply({ error: result.outcome, message: messages[result.outcome], quota }, 409);
  }
  return reply({ outcome: 'claimed', bonusCalendars: result.bonusCalendars, message: `太好了，已多送你 ${result.bonusCalendars} 份日曆額度。`, quota });
}
