import {auth} from '@/auth';
import {sql} from '@/lib/db';
import {readMedia} from '@/lib/submission-media';
import type {SubmissionDatabase} from '@/lib/submission-store';
export async function GET(request:Request) {
  if(process.env.DX_LOCAL_PREVIEW!=='1'||process.env.NODE_ENV!=='development')return Response.json({error:'not-found'},{status:404});
  const email=(await auth())?.user?.email;if(!email)return Response.json({error:'unauthenticated'},{status:401});
  const query=new URL(request.url).searchParams;
  const entry=await readMedia(sql() as unknown as SubmissionDatabase,email,query.get('code')??'',query.get('id')??'');
  return entry?Response.json({mediaId:entry.mediaId,status:entry.status,contentType:entry.contentType,size:entry.size},{headers:{'Cache-Control':'no-store'}}):Response.json({error:'not-found'},{status:404});
}
