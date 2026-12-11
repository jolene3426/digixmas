const mutedKey = "digixmas-muted";
const active = new Set<HTMLAudioElement>();
let recording = false;
let previewing = false;
let sharedTrack: HTMLAudioElement | undefined;
let stopTimer: ReturnType<typeof setTimeout> | undefined;
export const backgroundMusicUrl = "/audio/bgm-main.m4a";

export function backgroundMusicTrack() {
  if (!sharedTrack) {
    sharedTrack = new Audio(backgroundMusicUrl);
    sharedTrack.preload = "auto";
    sharedTrack.loop = true;
    try { const position = Number(sessionStorage.getItem("digixmas-music-position")); if (Number.isFinite(position) && position > 0) sharedTrack.currentTime = position; } catch {}
  }
  return sharedTrack;
}

export function pauseForPreview(busy: boolean) {
  if (previewing === busy) return;
  previewing = busy;
  window.dispatchEvent(new Event("digixmas-recording"));
}

export function senderMuted() {
  try { return localStorage.getItem(mutedKey) === "true"; } catch { return false; }
}

export function muteSenderAudio(muted: boolean) {
  try { localStorage.setItem(mutedKey, String(muted)); } catch {}
  if (muted) { stopEffects(); window.dispatchEvent(new Event("digixmas-audio-muted")); }
}

function stopEffects() {
  active.forEach(audio => audio.pause());
  active.clear();
}

export function pauseForRecording(busy: boolean) {
  if (recording === busy) return;
  recording = busy;
  if (busy) stopEffects();
  window.dispatchEvent(new Event("digixmas-recording"));
}

export function recordingActive() { return recording; }

const effectStarts = new WeakMap<HTMLAudioElement, () => void>();
const effectStartBudgetMs = 80;

export function stopEditorEffect(audio: HTMLAudioElement) {
  effectStarts.get(audio)?.();
  audio.pause();
}

export function playEditorEffect(file: string, prepared: ReadonlyMap<string, HTMLAudioElement>) {
  if (senderMuted() || recording) return;
  const audio = prepared.get(file);
  if (!audio) return;
  stopEditorEffect(audio);
  for (const previous of active) stopEditorEffect(previous);
  audio.currentTime = 0;
  active.add(audio);

  const deadline = window.setTimeout(() => stopEditorEffect(audio), effectStartBudgetMs);
  const release = () => {
    window.clearTimeout(deadline);
    audio.removeEventListener("ended", release);
    effectStarts.delete(audio);
    active.delete(audio);
  };

  effectStarts.set(audio, release);
  audio.addEventListener("ended", release);
  void audio.play().then(
    () => window.clearTimeout(deadline),
    () => { if (effectStarts.get(audio) === release) release(); },
  );
}

let disconnectBackgroundMusic: (() => void) | undefined;

export function connectBackgroundMusic(_track: HTMLAudioElement, isMuted = senderMuted) {
  const track = backgroundMusicTrack();
  // A route transition can briefly mount two audio owners.
  disconnectBackgroundMusic?.();
  if (stopTimer) clearTimeout(stopTimer);
  track.volume = .15;
  let connected = true;
  let pending: Promise<void> | undefined;

  function pause() {
    pending = undefined;
    track.pause();
  }

  function sync() {
    if (!connected) return;
    if (isMuted() || recordingActive() || previewing) {
      pause();
      return;
    }
    if (pending || !track.paused) return;
    const attempt = track.play();
    pending = attempt;
    const settled = () => { if (pending === attempt) pending = undefined; };
    // A rejected autoplay attempt leaves the gesture listeners in place.
    void attempt.then(settled, settled);
  }

  function retry(event: Event) {
    if (event.isTrusted) sync();
  }

  function resumePage(event: PageTransitionEvent) {
    if (event.persisted) sync();
  }

  function disconnect() {
    connected = false;
    stopTimer = setTimeout(() => track.pause(), 1500);
    window.removeEventListener("pointerdown", retry);
    window.removeEventListener("touchstart", retry);
    window.removeEventListener("click", retry);
    window.removeEventListener("keydown", retry);
    window.removeEventListener("digixmas-recording", sync);
    window.removeEventListener("pageshow", resumePage);
    window.removeEventListener("pagehide", savePosition);
    if (disconnectBackgroundMusic === disconnect) disconnectBackgroundMusic = undefined;
  }

  disconnectBackgroundMusic = disconnect;
  window.addEventListener("pointerdown", retry);
  window.addEventListener("touchstart", retry);
  window.addEventListener("click", retry);
  window.addEventListener("keydown", retry);
  window.addEventListener("digixmas-recording", sync);
  window.addEventListener("pageshow", resumePage);
  const savePosition = () => { try { sessionStorage.setItem("digixmas-music-position", String(track.currentTime)); } catch {} };
  window.addEventListener("pagehide", savePosition);
  sync();
  return { sync, disconnect };
}
