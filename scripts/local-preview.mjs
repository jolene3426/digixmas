import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,symlinkSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=resolve(process.cwd());
const port=Number(process.argv[2]??4391);
const now=process.argv[3]??'2026-12-20T04:00:00.000Z';
if(!Number.isInteger(port)||port<1024||port>65535||!Number.isFinite(Date.parse(now))) throw new Error('Usage: node scripts/local-preview.mjs [port] [ISO time]');
const dir=mkdtempSync(join(tmpdir(),'digixmas-isolated-preview-'));
const archive=execFileSync('git',['archive','--format=tar','HEAD'],{cwd:root,maxBuffer:100*1024*1024});
execFileSync('tar',['-x','-C',dir],{input:archive});
symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),'dir');
writeFileSync(join(dir,'next.config.ts'),"import type { NextConfig } from 'next';\nconst config: NextConfig = { cacheComponents: true, serverExternalPackages: ['@electric-sql/pglite', 'sharp', 'music-metadata'] };\nexport default config;\n");
const copy=(template,target)=>{const destination=join(dir,target);mkdirSync(join(destination,'..'),{recursive:true});copyFileSync(join(root,'tests/local-preview',template),destination);};
copy('db.ts','src/lib/db.ts');copy('auth.ts','src/auth.ts');copy('login.ts','src/app/api/test/login/route.ts');
copy('upload.ts','src/app/api/gift/media/upload/route.ts');copy('media-status.ts','src/app/api/gift/media/route.ts');
copy('media-access.ts','src/app/api/gift/media/access/route.ts');copy('blob.ts','src/app/api/test/blob/route.ts');
copy('clock.ts','src/lib/local-test-clock.ts');copy('seed-promo.ts','src/app/api/test/seed-promo/route.ts');
const clockFile=join(dir,'test-clock.txt');writeFileSync(clockFile,new Date(now).toISOString());
for(const path of ['src/app/api/gift/media/access/route.ts','src/app/api/test/blob/route.ts']) {
  const file=join(dir,path);
  writeFileSync(file,readFileSync(file,'utf8').replace("from './clock'", "from '@/lib/local-test-clock'"));
}
for(const path of ['src/app/api/gift/recipient/route.ts','src/app/api/gift/open/route.ts','src/app/api/dashboard/route.ts']) {
  const file=join(dir,path), content=readFileSync(file,'utf8');
  const clockPattern = /giftNow\((?:code|gift\.gift_code)\)/g;
  const replaced = content.replace(clockPattern, 'localNow()').replaceAll('new Date()', 'localNow()');
  if(replaced === content) throw new Error(`Expected test clock injection point missing: ${path}`);
  writeFileSync(file,"import { localNow } from '@/lib/local-test-clock';\n"+replaced);
}
const env={PATH:process.env.PATH??'/usr/bin:/bin',NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',DX_LOCAL_PREVIEW:'1',DX_LOCAL_PORT:String(port),DX_LOCAL_CLOCK:clockFile,DX_LOCAL_DB:join(dir,'test-db'),DX_LOCAL_MEDIA:join(dir,'test-media'),VERCEL_ENV:'preview',DIGIXMAS_PREVIEW_CLOCK_GIFT:process.env.DIGIXMAS_PREVIEW_CLOCK_GIFT??'',DIGIXMAS_PREVIEW_CLOCK_TIME:process.env.DIGIXMAS_PREVIEW_CLOCK_TIME??'',AUTH_SECRET:'local-preview-fake-secret-only',APP_ORIGIN:`http://127.0.0.1:${port}`,REMINDER_EMAIL_ENABLED:'false'};
process.stdout.write(`Isolated preview: http://127.0.0.1:${port}\nCopy and synthetic data: ${dir}\nSimulated server time: ${new Date(now).toISOString()}\nTest clock file: ${clockFile}\nFake users: alice, bob, mallory; POST /api/test/login with {"user":"alice"}.\nMedia uses a local-only multipart substitute, not Vercel Blob. No real accounts, secrets or cloud.\n`);
const child=spawn(process.execPath,[join(root,'node_modules/next/dist/bin/next'),'dev','--webpack','--hostname','127.0.0.1','--port',String(port)],{cwd:dir,env,stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('exit',code=>{process.exitCode=code??1;});
