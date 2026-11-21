import { tmpdir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

function inTemp(path: string | undefined): boolean {
  if (!path || !isAbsolute(path)) return false;
  const part = relative(resolve(tmpdir()), resolve(path));
  return part !== "" && part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
}

/** Test identities and a test clock are available only in a local, temporary environment. */
export function isolatedCalendarTest(): boolean {
  return process.env.CALENDAR_TEST_AUTH === "1" && !process.env.VERCEL && !process.env.DATABASE_URL && inTemp(process.env.CALENDAR_DB_PATH) && (!process.env.CALENDAR_MEDIA_DIR || inTemp(process.env.CALENDAR_MEDIA_DIR));
}
