import { readFileSync } from 'node:fs';

export function localNow() {
  return new Date(readFileSync(process.env.DX_LOCAL_CLOCK!, 'utf8'));
}
