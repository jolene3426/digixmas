import {auth} from '@/auth';
import {isDbConfigured} from '@/lib/db';
import {getGift,getDays,getContents} from '@/lib/gift-store';
import {getProgress} from '@/lib/progress';
import {getSettings} from '@/lib/recipient-settings';
import {senderDays} from '@/lib/recipient-view';

export async function GET(request:Request) {
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  if(!isDbConfigured()) return reply({error:'database-unavailable'},503);
  const email=(await auth())?.user?.email;
  if(!email) return reply({error:'unauthenticated'},401);
  const code=new URL(request.url).searchParams.get('code')??'';
  const gift=await getGift(code);
  if(!gift || gift.sender_email!==email || !gift.completed_at) return reply({error:'not-found'},404);
  const [days,contents,progress,settings]=await Promise.all([getDays(code),getContents(code),getProgress(code),getSettings(code)]);
  return reply({id:code,recipientName:gift.recipient_name??'',days:senderDays(days,contents,progress,new Date(),settings?.timezone??'')});
}
