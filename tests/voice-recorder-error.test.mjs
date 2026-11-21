import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failRecording } from '../src/app/studio/voice-recorder-error.mjs';

test('recorder errors stop resources and release the busy state for another attempt', () => {
  const calls = [];
  const track = { stop: () => calls.push('track stopped') };
  const recorder = { state: 'recording', stop: () => calls.push('recorder stopped') };
  const timer = setTimeout(() => {}, 60_000);

  failRecording({
    stream: { getTracks: () => [track] },
    recorder,
    timer,
    mounted: true,
    clearTimer: value => { clearTimeout(value); calls.push('timer cleared'); },
    setRecording: value => calls.push(`recording=${value}`),
    onBusyChange: value => calls.push(`busy=${value}`),
    setError: value => calls.push(`error=${value}`),
    message: 'Recording failed. Please try again.',
  });

  assert.deepEqual(calls, [
    'timer cleared',
    'recorder stopped',
    'track stopped',
    'recording=false',
    'busy=false',
    'error=Recording failed. Please try again.',
  ]);
});

test('recorder errors release resources without updating an unmounted component', () => {
  const calls = [];
  failRecording({
    stream: { getTracks: () => [{ stop: () => calls.push('track stopped') }] },
    recorder: { state: 'inactive', stop: () => calls.push('recorder stopped') },
    timer: null,
    mounted: false,
    clearTimer: () => calls.push('timer cleared'),
    setRecording: () => calls.push('state changed'),
    onBusyChange: () => calls.push('busy changed'),
    setError: () => calls.push('error changed'),
    message: 'Recording failed.',
  });

  assert.deepEqual(calls, ['track stopped']);
});
