"use client";
import { useEffect, useRef, useState } from "react";
import { useWords } from "./controls";
import { pauseForPreview, senderMuted } from "./editor-audio";
import { failRecording } from "./voice-recorder-error.mjs";

export default function VoiceRecorder({ audio, onChange, onBusyChange }: { audio?: string; onChange: (audio: string) => void; onBusyChange: (busy: boolean) => void }) {
  const { w } = useWords();
  const [recording, setRecording] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [preparation, setPreparation] = useState(0);
  const [error, setError] = useState("");
  const [playbackError, setPlaybackError] = useState(false);
  const [mutedHint, setMutedHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [seconds, setSeconds] = useState(5);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const player = useRef<HTMLAudioElement | null>(null);
  const playbackFrame = useRef<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const onMute = () => { player.current?.pause(); pauseForPreview(false); setPlaybackProgress(0); };
    window.addEventListener("digixmas-audio-muted", onMute);
    return () => {
      window.removeEventListener("digixmas-audio-muted", onMute);
      mounted.current = false;
      player.current?.pause();
      pauseForPreview(false);
      if (playbackFrame.current !== null) cancelAnimationFrame(playbackFrame.current);
      if (timer.current) clearTimeout(timer.current);
      if (hintTimer.current) clearTimeout(hintTimer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const started = performance.now();
    const countdown = setInterval(() => setSeconds(Math.max(0, 5 - Math.floor((performance.now() - started) / 1000))), 200);
    return () => clearInterval(countdown);
  }, [recording]);

  const play = (source: string, explicit = false) => {
    if (hintTimer.current) clearTimeout(hintTimer.current);
    setMutedHint(false);
    if (senderMuted()) {
      if (explicit) {
        setMutedHint(true);
        hintTimer.current = setTimeout(() => setMutedHint(false), 2500);
      }
      return;
    }
    player.current?.pause();
    if (playbackFrame.current !== null) cancelAnimationFrame(playbackFrame.current);
    setPlaybackProgress(0);
    pauseForPreview(true);
    const audioPlayer = new Audio(source);
    player.current = audioPlayer;
    const update = () => {
      if (!mounted.current || player.current !== audioPlayer) return;
      const duration = Number.isFinite(audioPlayer.duration) && audioPlayer.duration > 0 ? audioPlayer.duration : 5;
      setPlaybackProgress(Math.min(1, audioPlayer.currentTime / duration));
      if (!audioPlayer.paused && !audioPlayer.ended) playbackFrame.current = requestAnimationFrame(update);
    };
    audioPlayer.onended = () => { if (mounted.current && player.current === audioPlayer) { setPlaybackProgress(0); pauseForPreview(false); } };
    const isCurrent = () => mounted.current && player.current === audioPlayer;
    audioPlayer.onerror = () => { if (isCurrent()) { pauseForPreview(false); setPlaybackError(true); } };
    void audioPlayer.play().then(() => {
      if (!isCurrent()) return;
      setPlaybackError(false);
      playbackFrame.current = requestAnimationFrame(update);
    }, (cause: unknown) => {
      if (!isCurrent()) return;
      pauseForPreview(false);
      if (!explicit && cause instanceof DOMException && cause.name === "NotAllowedError") return;
      setPlaybackError(true);
    });
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  };
  async function start() {
    if (hintTimer.current) clearTimeout(hintTimer.current);
    setMutedHint(false);
    const previousPlayer = player.current;
    player.current = null;
    previousPlayer?.pause();
    pauseForPreview(false);
    if (playbackFrame.current !== null) cancelAnimationFrame(playbackFrame.current);
    setPlaybackProgress(0);
    setPlaybackError(false);
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(w("這個瀏覽器不支援錄音，請改用 Safari 或 Chrome。", "Recording is unavailable. Try Safari or Chrome."));
      return;
    }
    try {
      setRequesting(true);
      onBusyChange(true);
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { input.getTracks().forEach(track => track.stop()); return; }
      stream.current = input;
      for (let remaining = 3; remaining > 0; remaining--) {
        setPreparation(remaining);
        await new Promise(resolve => setTimeout(resolve, 1000));
        if (!mounted.current) return;
      }
      setPreparation(0);
      setRequesting(false);
      const media = new MediaRecorder(input);
      recorder.current = media;
      const chunks: BlobPart[] = [];
      let failed = false;
      const started = performance.now();
      media.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      media.onerror = () => {
        if (failed) return;
        failed = true;
        const currentTimer = timer.current;
        timer.current = null;
        failRecording({
          stream: input,
          recorder: media,
          timer: currentTimer,
          mounted: mounted.current,
          clearTimer: clearTimeout,
          setRecording,
          onBusyChange,
          setError,
          message: w("錄音失敗，請再試一次。", "Recording failed. Please try again."),
        });
      };
      media.onstop = () => {
        input.getTracks().forEach(track => track.stop());
        if (!mounted.current || failed) return;
        setRecording(false);
        const blob = new Blob(chunks, { type: (media.mimeType || "audio/webm").split(";")[0] });
        if (!blob.size || blob.size > 1024 * 1024 || performance.now() - started > 5500 || !/^audio\/(webm|ogg|mp4)$/.test(blob.type)) {
          onBusyChange(false);
          setError(w("錄音無法使用或超過 1 MB，請換瀏覽器再試。", "Recording is unavailable or exceeds 1 MB. Try another browser."));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => { if (mounted.current) { if (typeof reader.result === "string") { onChange(reader.result); play(reader.result); } onBusyChange(false); } };
        reader.onerror = () => { if (mounted.current) { setError(w("無法讀取錄音，請再試一次。", "Could not read the recording. Please try again.")); onBusyChange(false); } };
        reader.readAsDataURL(blob);
      };
      media.start();
      setSeconds(5);
      setRecording(true);
      timer.current = setTimeout(stop, 5000);
    } catch (cause) {
      stream.current?.getTracks().forEach(track => track.stop());
      if (mounted.current) { setRequesting(false); onBusyChange(false); }
      if (mounted.current) setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? w("麥克風權限遭拒絕，請在瀏覽器設定開啟後重試。", "Microphone access was denied. Enable it in browser settings and try again.") : w("無法啟動麥克風，請檢查裝置或改用其他瀏覽器。", "Could not start the microphone. Check your device or try another browser."));
    }
  }
  const notice = error || (playbackError ? w("無法播放錄音，請再試一次。", "Could not play the recording. Try again.") : "");
  return <div className="v15-recorder">
    <p className="v15-editor-line" aria-live="polite">{mutedHint
      ? w("記得打開右上角的聲音喔", "Turn on sound in the top right")
      : w("讓小熊開口說話！", "Let the bear speak!")}</p>
    <div className="voice-controls">
      {preparation > 0 ? <output aria-live="polite">{preparation}</output> : recording ? (
        <div className="v15-recording">
          <output aria-live="off">{w(`${seconds} 秒`, `${seconds}s`)}</output>
          <div className="v15-record-track">
            <progress className="sr-only" aria-label={w("錄音進度", "Recording progress")} value={5 - seconds} max={5} />
          </div>
        </div>
      ) : <div className="voice-playback">
        <button type="button" className="v15-record" disabled={requesting} onClick={start}>
          {requesting ? w("等待麥克風…", "Waiting for microphone…") :
            audio ? w("重新錄音", "Record again") : <><span aria-hidden="true">●</span> REC (5s)</>}
        </button>
        {audio && <button type="button" className="v15-play" aria-label={w("播放錄音", "Play recording")}
          onClick={() => play(audio, true)}><svg className="v15-play-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2v12l10-6Z" /></svg><svg className="v15-play-progress" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="21" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - playbackProgress} />
          </svg></button>}
      </div>}
    </div>
    {notice && !mutedHint && <p role="alert">{notice}</p>}
  </div>;
}
