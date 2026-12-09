import {auth} from '@/auth';
import {sql} from '@/lib/db';
import {authorizedMediaPath} from '@/lib/media-access';
import type {SubmissionDatabase} from '@/lib/submission-store';
export async function GET(request:Request) {
  if(process.env.DX_LOCAL_PREVIEW!=='1'||process.env.NODE_ENV!=='development')return Response.json({error:'not-found'},{status:404});
  const email=(await auth())?.user?.email;if(!email)return Response.json({error:'unauthenticated'},{status:401});
  const query=new URL(request.url).searchParams,code=query.get('code')??'',day=Number(query.get('day'));
  const path=await authorizedMediaPath(sql() as unknown as SubmissionDatabase,code,day,email,localNow());
  if(!path)return Response.json({error:'not-found'},{status:404});
  return Response.json({url:`/api/test/blob?code=${encodeURIComponent(code)}&day=${day}`,simulated:true},{headers:{'Cache-Control':'no-store'}});
}
import { localNow } from './clock';
