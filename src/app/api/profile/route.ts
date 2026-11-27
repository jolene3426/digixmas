import { auth } from '@/auth';
import { isDbConfigured, sql } from '@/lib/db';
import { createProfile, getProfile } from '@/lib/account-store';
import type { SubmissionDatabase } from '@/lib/submission-store';

const reply = (body: unknown, status = 200) => Response.json(body, {status,headers:{'Cache-Control':'no-store'}});
export async function GET() {
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  return reply({name:await getProfile(sql() as unknown as SubmissionDatabase,email)});
}
export async function POST(request:Request) {
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  const body=await request.json().catch(()=>null);
  const name=typeof body?.name==='string' ? body.name.trim() : '';
  if (!name || Array.from(name).length>80) return reply({error:'invalid-name'},400);
  return reply({name:await createProfile(sql() as unknown as SubmissionDatabase,email,name)});
}
