"use client";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { LANG_COOKIE, type Lang } from "@/lib/request-language";
import { backgroundMusicTrack, connectBackgroundMusic, muteSenderAudio, senderMuted } from "./editor-audio";
import "./sender-controls.css";

export const Language = createContext<Lang>("zh");
// The server paints this request's language (manual cookie, otherwise Taiwan → zh).
// That value is the hydration snapshot, so the first paint matches and a saved choice stays put.
const LANG_KEY = "digixmas-lang";
const LANG_MAX_AGE = 60 * 60 * 24 * 365;
const defaultServerLanguage = { lang: "en" as Lang, manual: false };
const ServerLanguage = createContext(defaultServerLanguage);
const langListeners = new Set<() => void>();
let memoryLang: Lang | null = null;
let regionalLang: Lang = "en";
let adoptedServerLanguage = false;
let localeRequest: Promise<void> | null = null;
function readLang(): Lang {
  if (memoryLang) return memoryLang;
  try { const saved = window.localStorage.getItem(LANG_KEY); if (saved === "zh" || saved === "en") return saved; } catch {}
  return regionalLang;
}
function writeLangCookie(next: Lang) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LANG_COOKIE}=${next}; Path=/; Max-Age=${LANG_MAX_AGE}; SameSite=Lax${secure}`;
}
function saveLang(next: Lang) {
  memoryLang = next;
  try { window.localStorage.setItem(LANG_KEY, next); } catch { /* storage unavailable: keep in memory only */ }
  try { writeLangCookie(next); } catch { /* cookie unavailable: localStorage still holds the choice */ }
  langListeners.forEach(listener => listener());
}
function subscribeLang(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === LANG_KEY) { memoryLang = null; listener(); } };
  langListeners.add(listener); window.addEventListener("storage", onStorage);
  return () => { langListeners.delete(listener); window.removeEventListener("storage", onStorage); };
}
export function useWords() { const lang=useContext(Language); return {lang, w:(zh:string,en:string)=>lang==="zh"?zh:en}; }
export function LanguageRoot({ initialLang, manual = false, children }: { initialLang: Lang; manual?: boolean; children: ReactNode }) {
  // Layout runs before the store's passive snapshot check, so a Taiwan first
  // paint stays Traditional Chinese instead of snapping back to English.
  useLayoutEffect(() => {
    if (adoptedServerLanguage) return;
    regionalLang = initialLang;
    adoptedServerLanguage = true;
  }, [initialLang]);
  return <ServerLanguage.Provider value={{ lang: initialLang, manual }}>{children}</ServerLanguage.Provider>;
}
export function useLanguagePreference() {
  const server = useContext(ServerLanguage);
  const lang = useSyncExternalStore(subscribeLang, readLang, () => server.lang);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (saved === "zh" || saved === "en") { writeLangCookie(saved); return; }
    } catch { /* storage unavailable: keep the server decision */ }
    if (server.manual) return;
    if (!localeRequest) localeRequest = fetch("/api/locale", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        const next: Lang = data?.language === "zh" ? "zh" : "en";
        // The document already painted Traditional Chinese from the request.
        // A later locale response must not flip that first paint back to English.
        if (next === regionalLang || (regionalLang === "zh" && next === "en")) return;
        regionalLang = next;
        langListeners.forEach(listener => listener());
      })
      .catch(() => {});
  }, [server.lang, server.manual]);
  return { lang, toggleLanguage: () => saveLang(lang === "zh" ? "en" : "zh") };
}

export function LanguageToggle({ lang, onToggle }: { lang: Lang; onToggle: () => void }) {
  const destination = lang === "en" ? "zh" : "en";
  return <button type="button" className="control language-toggle" data-language-destination={destination}
    aria-label={destination === "zh" ? "Switch to Traditional Chinese" : "切換至英文"} onClick={onToggle}>
    {destination === "zh" ? "CN" : "EN"}
  </button>;
}

export function Controls({ children, workshopIcons = false }: { children: ReactNode; workshopIcons?: boolean }) {
  const { lang, toggleLanguage } = useLanguagePreference(); const [playing,setPlaying]=useState(false); const [audioError,setAudioError]=useState("");
  const context=useRef<AudioContext|null>(null); const timer=useRef<ReturnType<typeof setInterval>|null>(null);
  useEffect(()=>()=>{if(timer.current)clearInterval(timer.current);void context.current?.close()},[]);
  const music = useRef<ReturnType<typeof connectBackgroundMusic> | null>(null);
  useEffect(() => {
    if (!workshopIcons) return;
    const track = backgroundMusicTrack();
    track.loop = true;
    const connection = connectBackgroundMusic(track);
    music.current = connection;
    const initial = window.setTimeout(() => setPlaying(!senderMuted()), 0);
    return () => {
      window.clearTimeout(initial);
      connection.disconnect();
      music.current = null;
    };
  }, [workshopIcons]);

  async function toggleMusic(){
    if (workshopIcons) {
      const mute = !senderMuted();
      muteSenderAudio(mute);
      music.current?.sync();
      setPlaying(!mute);
      return;
    }
    if(playing){if(timer.current)clearInterval(timer.current);timer.current=null;await context.current?.suspend();setPlaying(false);return;}
    try{ const ctx=context.current ?? new AudioContext();context.current=ctx;await ctx.resume();let i=0;const notes=[261.63,329.63,392,523.25,392,329.63,293.66,349.23,440,523.25,440,349.23];const note=()=>{const oscillator=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;oscillator.type="sine";oscillator.frequency.value=notes[i++%notes.length];gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.035,now+.03);gain.gain.exponentialRampToValueAtTime(.0001,now+.5);oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start(now);oscillator.stop(now+.52);};note();timer.current=setInterval(note,600);setPlaying(true);setAudioError("");}catch{setAudioError(lang==="zh"?"無法播放背景音樂。":"Background music is unavailable.");}
  }
  return (
    <Language.Provider value={lang}>
      <div className="studio-controls">
        <LanguageToggle lang={lang} onToggle={toggleLanguage} />
        <button type="button" className="control"
          aria-label={playing ? "關閉音樂 / Turn music off" : "開啟音樂 / Turn music on"}
          aria-pressed={playing} onClick={toggleMusic}>
          <span className="standard-control-icon">{playing ? "♫" : "♪"}</span>
          {workshopIcons && <svg className="workshop-control-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9v6h4l5 4V5L8 9H4z" />
            <path d={playing ? "M16 9c1.5 1.6 1.5 4.4 0 6M18.5 6.5c3 3 3 8 0 11" : "M16 9l5 6m0-6-5 6"}
              fill="none" stroke="currentColor" strokeWidth={playing ? 1.8 : 2} strokeLinecap="round" />
          </svg>}
        </button>
      </div>
      {audioError && <p role="alert">{audioError}</p>}
      {children}
    </Language.Provider>
  );
}
