import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { dashboard } from '@/lib/account-store';
import { isValidTimeZone } from '@/lib/progress';
import type { SubmissionDatabase } from '@/lib/submission-store';

export async function GET(request:Request) {
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  const timezone=new URL(request.url).searchParams.get('timezone') ?? '';
  if (!isValidTimeZone(timezone)) return reply({error:'invalid-timezone'},400);
  return reply(await dashboard(sql() as unknown as SubmissionDatabase,email,timezone,new Date()));
}
