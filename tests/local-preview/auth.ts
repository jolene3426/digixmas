import { headers } from 'next/headers';

export async function auth() {
  if (process.env.DX_LOCAL_PREVIEW !== '1' || process.env.NODE_ENV !== 'development') return null;
  const h=await headers();
  if (h.get('host') !== `127.0.0.1:${process.env.DX_LOCAL_PORT}`) return null;
  const value=h.get('cookie')?.match(/(?:^|;\s*)dx_test_user=(alice|bob|mallory)(?:;|$)/)?.[1];
  return value ? {user:{email:`${value}@example.test`,name:value}} : null;
}
export async function signIn() { throw new Error('Use the local test login endpoint'); }
export async function signOut() { throw new Error('Use the local test login endpoint'); }
export const handlers={GET:()=>new Response('local test only',{status:404}),POST:()=>new Response('local test only',{status:404})};
