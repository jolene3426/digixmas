import { isDbConfigured, sql } from '@/lib/db';
import { unsubscribe } from '@/lib/unsubscribe';
import type { SubmissionDatabase } from '@/lib/submission-store';

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (!/^[A-Za-z0-9_.-]{1,512}$/.test(token)) return new Response('連結無效。', { status: 400, headers });
  return new Response(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>取消提醒</title><p>確認取消這份禮物的提醒郵件？</p><form method="post" action="/api/gift/unsubscribe"><input type="hidden" name="token" value="${token}"><button type="submit">取消提醒</button></form></html>`, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function POST(request: Request) {
  const secret = process.env.AUTH_SECRET;
  if (!isDbConfigured() || !secret) return new Response('服務暫時無法使用。', { status: 503, headers });
  const form = await request.formData().catch(() => null);
  const token = form?.get('token');
  if (typeof token !== 'string' || !await unsubscribe(sql() as unknown as SubmissionDatabase, token, secret)) return new Response('此連結無效或已不適用。', { status: 400, headers });
  return new Response('已取消這份禮物的提醒。', { headers });
}
