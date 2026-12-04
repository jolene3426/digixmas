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

export function playEditorEffect(file: string) {
  if (senderMuted() || recording) return;
  const audio = new Audio(`/audio/${file}.mp3`);
  active.add(audio);
  const release = () => active.delete(audio);
  audio.addEventListener("ended", release, { once: true });
  audio.play().catch(release);
}
