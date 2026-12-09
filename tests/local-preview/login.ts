export async function POST(request:Request) {
  if (process.env.DX_LOCAL_PREVIEW !== '1' || process.env.NODE_ENV !== 'development' || request.headers.get('host') !== `127.0.0.1:${process.env.DX_LOCAL_PORT}`) return new Response(null,{status:404});
  const body=await request.json().catch(()=>null);
  if (!['alice','bob','mallory'].includes(body?.user)) return Response.json({error:'invalid-user'},{status:400});
  return Response.json({user:body.user},{headers:{'Set-Cookie':`dx_test_user=${body.user}; Path=/; HttpOnly; SameSite=Lax`,'Cache-Control':'no-store'}});
}
