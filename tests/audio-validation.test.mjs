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
  assert.equal(await validateRecording(wav(1),'audio/ogg'),false);
  assert.equal(await validateRecording(Buffer.from('not audio'),'audio/wav'),false);
});
