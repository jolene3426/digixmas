"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Lang = "zh" | "en";
const Language = createContext<Lang>("zh");
export function useWords() { const lang=useContext(Language); return {lang, w:(zh:string,en:string)=>lang==="zh"?zh:en}; }
export function Controls({ children }: { children: ReactNode }) {
  const [lang,setLang]=useState<Lang>("zh"); const [playing,setPlaying]=useState(false); const [audioError,setAudioError]=useState("");
  const context=useRef<AudioContext|null>(null); const timer=useRef<ReturnType<typeof setInterval>|null>(null);
  useEffect(()=>()=>{if(timer.current)clearInterval(timer.current);void context.current?.close()},[]);
  async function toggleMusic(){
    if(playing){if(timer.current)clearInterval(timer.current);timer.current=null;await context.current?.suspend();setPlaying(false);return;}
    try{ const ctx=context.current ?? new AudioContext();context.current=ctx;await ctx.resume();let i=0;const notes=[261.63,329.63,392,523.25,392,329.63,293.66,349.23,440,523.25,440,349.23];const note=()=>{const oscillator=ctx.createOscillator(),gain=ctx.createGain(),now=ctx.currentTime;oscillator.type="sine";oscillator.frequency.value=notes[i++%notes.length];gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.035,now+.03);gain.gain.exponentialRampToValueAtTime(.0001,now+.5);oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start(now);oscillator.stop(now+.52);};note();timer.current=setInterval(note,600);setPlaying(true);setAudioError("");}catch{setAudioError(lang==="zh"?"無法播放背景音樂。":"Background music is unavailable.");}
  }
  return <Language.Provider value={lang}><div className="studio-controls"><button type="button" className="control" aria-label="切換語言 / Change language" onClick={()=>setLang(lang==="zh"?"en":"zh")}>{lang==="zh"?"EN":"中"}</button><button type="button" className="control" aria-label={playing?"關閉音樂 / Turn music off":"開啟音樂 / Turn music on"} aria-pressed={playing} onClick={toggleMusic}>{playing?"♫":"♪"}</button></div>{audioError&&<p role="alert">{audioError}</p>}{children}</Language.Provider>;
}
