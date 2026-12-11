import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backgroundMusicTrack, connectBackgroundMusic, pauseForPreview } from '../src/app/studio/editor-audio.ts';

test('one preloaded track survives route owner changes and pauses for voice preview', async () => {
  const previous = { window: globalThis.window, Audio: globalThis.Audio, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage };
  class FakeAudio {
    constructor(src) { this.src = src; this.paused = true; this.currentTime = 15; }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  globalThis.window = new EventTarget();
  globalThis.Audio = FakeAudio;
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.sessionStorage = { getItem: () => null, setItem() {} };
  try {
    const track = backgroundMusicTrack();
    assert.equal(track.src, '/audio/bgm-main.m4a');
    assert.equal(track.preload, 'auto');
    const first = connectBackgroundMusic(track);
    assert.equal(track.paused, false);
    first.disconnect();
    const second = connectBackgroundMusic(backgroundMusicTrack());
    assert.equal(backgroundMusicTrack(), track);
    assert.equal(track.currentTime, 15);
    pauseForPreview(true);
    assert.equal(track.paused, true);
    pauseForPreview(false);
    assert.equal(track.paused, false);
    second.disconnect();
    await new Promise(resolve => setTimeout(resolve, 1550));
  } finally { Object.assign(globalThis, previous); }
});
