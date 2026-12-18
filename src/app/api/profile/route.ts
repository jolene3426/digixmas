import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { ensureProfile, saveProfile } from '@/lib/account-store';
import { displayName } from '@/lib/display-name';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, {status,headers:{'Cache-Control':'no-store'}});
export async function GET() {
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const user=(await auth())?.user;
  const email=user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  return reply({name:await ensureProfile(sql() as unknown as SubmissionDatabase,email,user?.name)});
}
export async function POST(request:Request) {
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  const body=await request.json().catch(()=>null);
  const name=displayName(body?.name);
  if (!name) return reply({error:'invalid-name'},400);
  return reply({name:await saveProfile(sql() as unknown as SubmissionDatabase,email,name)});
}
