const mutedKey = "digixmas-muted";
const active = new Set<HTMLAudioElement>();
let recording = false;

export function senderMuted() {
  try { return localStorage.getItem(mutedKey) === "true"; } catch { return false; }
}

export function muteSenderAudio(muted: boolean) {
  try { localStorage.setItem(mutedKey, String(muted)); } catch {}
  if (muted) stopEffects();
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

export function connectBackgroundMusic(track: HTMLAudioElement, isMuted = senderMuted) {
  // A route transition can briefly mount two audio owners.
  disconnectBackgroundMusic?.();
  track.volume = .15;
  let connected = true;
  let pending: Promise<void> | undefined;

  function pause() {
    pending = undefined;
    track.pause();
  }

  function sync() {
    if (!connected) return;
    if (isMuted() || recordingActive()) {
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
    pause();
    window.removeEventListener("pointerdown", retry);
    window.removeEventListener("touchstart", retry);
    window.removeEventListener("click", retry);
    window.removeEventListener("keydown", retry);
    window.removeEventListener("digixmas-recording", sync);
    window.removeEventListener("pageshow", resumePage);
    window.removeEventListener("pagehide", pause);
    if (disconnectBackgroundMusic === disconnect) disconnectBackgroundMusic = undefined;
  }

  disconnectBackgroundMusic = disconnect;
  window.addEventListener("pointerdown", retry);
  window.addEventListener("touchstart", retry);
  window.addEventListener("click", retry);
  window.addEventListener("keydown", retry);
  window.addEventListener("digixmas-recording", sync);
  window.addEventListener("pageshow", resumePage);
  window.addEventListener("pagehide", pause);
  sync();
  return { sync, disconnect };
}
