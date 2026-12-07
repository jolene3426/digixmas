import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// mediaFor and request() live in a .ts module that imports React components,
// so this file checks the decision logic the way it is written in source
// rather than executing the browser bundle. Each assertion pins one behaviour
// that a real upload path depends on.

const source = readFileSync(new URL('../src/app/studio/unified-submission.ts', import.meta.url), 'utf8');

test('only recording-too-long is mapped to the re-record message', () => {
  // The classification lives in one exported helper; the assertion is on its
  // body so a stray branch cannot be added elsewhere and slip past this test.
  const helper = source.slice(source.indexOf('export function submissionErrorKind'));
  const body = helper.slice(0, helper.indexOf('\n}'));
  assert.ok(body.length > 0, 'request() should still classify errors in one place');
  assert.match(body, /if \(error === "recording-too-long"\) return "recording";/);
  // A photo that fails hash/format checks is not a too-long recording.
  assert.doesNotMatch(body, /upload-rejected[\s\S]{0,40}record/);
});

test('a 422 probe reports the rejection instead of uploading again', () => {
  const body = source.slice(source.indexOf('if (!entry.uploaded)'));
  // The probe response must be inspected for 422 before the upload branch.
  const probeAt = body.indexOf('probe?.status === 422');
  const uploadAt = body.indexOf('await uploadFile(');
  assert.ok(probeAt > -1, 'mediaFor should check for a 422 probe response');
  assert.ok(uploadAt > -1, 'mediaFor should still upload on a normal miss');
  assert.ok(probeAt < uploadAt, 'the 422 check must run before uploadFile');
  assert.match(body, /new SubmissionError\("recording", "Recording is too long"\)/);
  assert.match(body, /new SubmissionError\("rejected"/);
});
