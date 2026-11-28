/** Compare the direct database host against an independently pinned preview target. */
export function previewTargetMatches(env) {
  if (env.VERCEL_ENV !== 'preview') return false;
  const pinnedHost=env.DIGIXMAS_PREVIEW_DB_HOST?.trim().toLowerCase();
  const pinnedProject=env.DIGIXMAS_PREVIEW_NEON_PROJECT_ID?.trim();
  const managedProject=env.NEON_PROJECT_ID?.trim();
  const managedHost=env.PGHOST_UNPOOLED?.trim().toLowerCase();
  const expected=pinnedHost || (pinnedProject && pinnedProject===managedProject ? managedHost : '');
  let actual='';
  try {actual=new URL(env.DATABASE_URL_UNPOOLED ?? '').hostname.toLowerCase();} catch {return false;}
  return Boolean(expected && actual && expected===actual);
}
