/** @param {{stream: MediaStream, recorder: MediaRecorder, timer: ReturnType<typeof setTimeout> | null, mounted: boolean, clearTimer: (timer: ReturnType<typeof setTimeout>) => void, setRecording: (value: boolean) => void, onBusyChange: (value: boolean) => void, setError: (value: string) => void, message: string}} options */
export function failRecording({ stream, recorder, timer, mounted, clearTimer, setRecording, onBusyChange, setError, message }) {
  if (timer) clearTimer(timer);
  if (recorder.state === 'recording') recorder.stop();
  stream.getTracks().forEach(track => track.stop());
  if (!mounted) return;
  setRecording(false);
  onBusyChange(false);
  setError(message);
}
