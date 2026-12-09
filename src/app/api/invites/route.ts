import {auth} from '@/auth';
import {isDbConfigured,sql} from '@/lib/db';
import {resolveInvite} from '@/lib/invite-store';
import type {SubmissionDatabase} from '@/lib/submission-store';

export async function POST(request:Request) {
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if (!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if (!email) return reply({error:'unauthenticated'},401);
  const body=await request.json().catch(()=>null);
  const token=typeof body?.linkToken==='string'?body.linkToken:'';
  const timezone=typeof body?.timezone==='string'?body.timezone:'';
  const result=await resolveInvite(sql() as unknown as SubmissionDatabase,token,email,timezone,process.env.LEGACY_SHARE_SECRET);
  return result.status===200?reply({calendarId:result.calendarId,timezone:result.timezone,action:result.action,accountEmail:email}):reply({error:result.error},result.status);
}
