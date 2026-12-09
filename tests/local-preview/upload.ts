import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { auth } from '@/auth';
import { sql } from '@/lib/db';
import { registerMedia,markMediaReady,mediaPath,MAX_AUDIO_BYTES,MAX_MEDIA_BYTES } from '@/lib/submission-media';
import { validatePhoto } from '@/lib/photo-validation';
import { validateRecording } from '@/lib/audio-validation';
import type { SubmissionDatabase } from '@/lib/submission-store';

export async function POST(request:Request) {
  if(process.env.DX_LOCAL_PREVIEW!=='1' || process.env.NODE_ENV!=='development' || !process.env.DX_LOCAL_MEDIA) return Response.json({error:'not-found'},{status:404});
  const email=(await auth())?.user?.email;if(!email)return Response.json({error:'unauthenticated'},{status:401});
  const f=await request.formData().catch(()=>null);
  const code=f?.get('code'),id=f?.get('id'),kind=f?.get('kind'),digest=f?.get('sha256'),file=f?.get('file');
  if(typeof code!=='string'||typeof id!=='string'||typeof kind!=='string'||typeof digest!=='string'||!(file instanceof File)) return Response.json({error:'invalid-body'},{status:400});
  if(file.size<=0||file.size>(kind==='audio'?MAX_AUDIO_BYTES:MAX_MEDIA_BYTES))return Response.json({error:'file-too-large'},{status:413});
  const db=sql() as unknown as SubmissionDatabase;
  const entry=await registerMedia(db,email,code,id,kind,file.type,digest);
  if(!entry)return Response.json({error:'media-unavailable'},{status:409});
  const bytes=Buffer.from(await file.arrayBuffer());
  if(createHash('sha256').update(bytes).digest('hex')!==digest || !(kind==='audio'?await validateRecording(bytes,file.type):await validatePhoto(bytes,file.type))) return Response.json({error:'invalid-file'},{status:415});
  const dir=join(process.env.DX_LOCAL_MEDIA,code);await mkdir(dir,{recursive:true});
  const filePath=join(dir,id);
  try {await writeFile(filePath,bytes,{flag:'wx'});} catch(error) {
    if(!(error instanceof Error) || !('code' in error) || error.code!=='EEXIST' || !(await readFile(filePath)).equals(bytes)) return Response.json({error:'media-conflict'},{status:409});
  }
  if(!await markMediaReady(db,code,id,mediaPath(code,id),file.type,bytes.length,digest)) return Response.json({error:'media-unavailable'},{status:409});
  return Response.json({mediaId:id,status:'ready'},{headers:{'Cache-Control':'no-store'}});
}
