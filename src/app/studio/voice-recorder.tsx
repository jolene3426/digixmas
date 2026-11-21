"use client";
import { useEffect, useRef, useState } from "react";
import { useWords } from "./controls";
import { failRecording } from "./voice-recorder-error.mjs";

export default function VoiceRecorder({ onChange, onBusyChange }: { onChange: (audio: string) => void; onBusyChange: (busy: boolean) => void }) {
  const { w } = useWords();
  const [recording, setRecording] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  };
  async function start() {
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
      setRequesting(false);
      stream.current = input;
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
        reader.onload = () => { if (mounted.current) { if (typeof reader.result === "string") onChange(reader.result); onBusyChange(false); } };
        reader.onerror = () => { if (mounted.current) { setError(w("無法讀取錄音，請再試一次。", "Could not read the recording. Please try again.")); onBusyChange(false); } };
        reader.readAsDataURL(blob);
      };
      media.start();
      setRecording(true);
      timer.current = setTimeout(stop, 5000);
    } catch (cause) {
      stream.current?.getTracks().forEach(track => track.stop());
      if (mounted.current) { setRequesting(false); onBusyChange(false); }
      if (mounted.current) setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? w("麥克風權限遭拒絕，請在瀏覽器設定開啟後重試。", "Microphone access was denied. Enable it in browser settings and try again.") : w("無法啟動麥克風，請檢查裝置或改用其他瀏覽器。", "Could not start the microphone. Check your device or try another browser."));
    }
  }
  return <><p className="note">{w("需要麥克風權限，最多錄製 5 秒。", "Microphone access is required. Record up to 5 seconds.")}</p><button type="button" className="secondary" disabled={requesting} onClick={recording ? stop : start}>{requesting ? w("等待麥克風權限…", "Waiting for microphone…") : recording ? w("停止錄音", "Stop recording") : w("錄製或重新錄音", "Record or re-record")}</button>{error && <p role="alert">{error}</p>}</>;
}
