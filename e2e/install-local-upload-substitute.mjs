// Test copies only: the backend's local preview uses multipart, not Blob.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
const directory = realpathSync(process.argv[2]);
const temporaryRoots = [realpathSync(tmpdir()), realpathSync('/tmp')];
if (!temporaryRoots.some(root => directory.startsWith(root + sep)) || !directory.split(sep).at(-1).startsWith('digixmas-isolated-preview-')) throw Error('Expected an isolated local preview copy');
readFileSync(join(directory, 'test-clock.txt'));
const file = join(directory, 'src/app/studio/unified-submission.ts');
const source = readFileSync(file, 'utf8');
const original = 'from "@vercel/blob/client"';
if (source.split(original).length !== 2) throw Error('Expected exactly one Blob import');
writeFileSync(file, source.replace(original, 'from "./local-test-upload"'));
writeFileSync(join(directory, 'src/app/studio/local-test-upload.ts'), `export async function upload(_path: string, blob: Blob, options: {clientPayload: string}) {
 const {code,id,kind,sha256}=JSON.parse(options.clientPayload);
 const form=new FormData();form.set("code",code);form.set("id",id);form.set("kind",kind);form.set("sha256",sha256);form.set("file",blob,kind);
 const response=await fetch("/api/gift/media/upload",{method:"POST",body:form});if(!response.ok)throw new Error("test upload failed");return response.json();
}\n`);
console.log('Installed fake upload in isolated test copy only');
