import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecording } from '../src/lib/audio-validation.ts';

function wav(seconds) {
  const samples=Math.round(8000*seconds), bytes=Buffer.alloc(44+samples);
  bytes.write('RIFF',0); bytes.writeUInt32LE(bytes.length-8,4); bytes.write('WAVEfmt ',8); bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20); bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(8000,24); bytes.writeUInt32LE(8000,28);
  bytes.writeUInt16LE(1,32); bytes.writeUInt16LE(8,34); bytes.write('data',36); bytes.writeUInt32LE(samples,40);
  return bytes;
}
test('recording parser permits at most five seconds and rejects invalid audio', async () => {
  assert.equal(await validateRecording(wav(5),'audio/wav'),true);
  assert.equal(await validateRecording(wav(5.1),'audio/wav'),false);
  assert.equal(await validateRecording(wav(5.01),'audio/wav'),false);
  assert.equal(await validateRecording(wav(1),'audio/ogg'),false);
  assert.equal(await validateRecording(Buffer.from('not audio'),'audio/wav'),false);
});

test('real encoders accept a five-second take and reject a six-second one', async t => {
  const {spawnSync} = await import('node:child_process');
  const {mkdtempSync,readFileSync,rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  if (spawnSync('ffmpeg',['-version'],{stdio:'ignore'}).status !== 0) return t.skip('ffmpeg unavailable');
  const dir=mkdtempSync(join(tmpdir(),'digixmas-audio-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const [format,codec,mime] of [['webm','libopus','audio/webm'],['ipod','aac','audio/mp4'],['mp4','aac','audio/mp4'],['ogg','libopus','audio/ogg']]) {
    // 5s and 5.5s both occur in practice: the recorder stops at 5500ms and
    // container padding stretches a 5s take to roughly 5.05s.
    for (const [seconds,expected] of [[5,true],[5.5,true],[6,false]]) {
      const path=join(dir,`${format}-${seconds}`);
      const result=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`sine=frequency=440:duration=${seconds}`,'-c:a',codec,'-f',format,path]);
      assert.equal(result.status,0,`${format} encoder failed`);
      assert.equal(await validateRecording(readFileSync(path),mime),expected,`${format} ${seconds}s`);
    }
  }
});
