import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {auth} from '@/auth';
import {sql} from '@/lib/db';
import {authorizedMediaPath} from '@/lib/media-access';
import type {SubmissionDatabase} from '@/lib/submission-store';
export async function GET(request:Request) {
  if(process.env.DX_LOCAL_PREVIEW!=='1'||process.env.NODE_ENV!=='development'||!process.env.DX_LOCAL_MEDIA)return new Response(null,{status:404});
  const email=(await auth())?.user?.email;if(!email)return new Response(null,{status:401});
  const q=new URL(request.url).searchParams,code=q.get('code')??'',day=Number(q.get('day'));
  const path=await authorizedMediaPath(sql() as unknown as SubmissionDatabase,code,day,email,localNow());
  if(!path)return new Response(null,{status:404});
  const id=path.split('/').at(-1)!;
  const rows=await sql().query('SELECT content_type FROM digixmas.submission_media WHERE gift_code=$1 AND media_id=$2',[code,id]);
  const bytes=await readFile(join(process.env.DX_LOCAL_MEDIA,code,id)).catch(()=>null);
  return bytes?new Response(bytes,{headers:{'Content-Type':String(rows[0]?.content_type??'application/octet-stream'),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}}):new Response(null,{status:404});
}
import { localNow } from './clock';
