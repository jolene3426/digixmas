"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Language, LanguageToggle, useLanguagePreference } from "../studio/controls";
import { connectBackgroundMusic } from "../studio/editor-audio";
import SenderLogin from "./sender-login";
import { copy } from "./copy";
import styles from "./sender-landing.module.css";

const artwork = "/v14/sender-landing";
const muteKey = "digixmas-muted";
const knockAnimationMs = 1150;
const openDoorHoldMs = 600;
const soundStartBudgetMs = 120;
const titleSizes = "min(66.5vw, 30.7dvh)";
const pedestalSizes = "min(76.7vw, 35.4dvh)";
const stepSizes = "min(27vw, 12.5dvh)";
const houseSizes = "min(79.3vw, 36.7dvh)";
const steps = [[736, 597], [786, 549], [740, 821]] as const;

type Phase = "ready" | "starting" | "knocking" | "open" | "login";

export default function SenderLanding() {
  const { lang, toggleLanguage } = useLanguagePreference();
  const words = copy[lang];
  const [phase, setPhase] = useState<Phase>("ready");
  const [loadOpenArt, setLoadOpenArt] = useState(false);
  const [openArtDecoded, setOpenArtDecoded] = useState(false);
  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(false);
  const musicConnection = useRef<ReturnType<typeof connectBackgroundMusic> | null>(null);
  const knocking = useRef(false);
  const timers = useRef(new Set<number>());
  const stage = useRef<HTMLDivElement>(null);
  const door = useRef<HTMLButtonElement>(null);
  const login = useRef<HTMLDialogElement>(null);
  const bgm = useRef<HTMLAudioElement>(null);
  const knock = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const pending = timers.current;
    const music = bgm.current;
    const sound = knock.current;
    let savedMute = false;
    try { savedMute = localStorage.getItem(muteKey) === "true"; } catch {}
    mutedNow.current = savedMute;
    const syncMute = window.setTimeout(() => setMuted(mutedNow.current), 0);
    pending.add(syncMute);
    const connection = music ? connectBackgroundMusic(music, () => mutedNow.current) : null;
    musicConnection.current = connection;
    return () => {
      pending.forEach(timer => window.clearTimeout(timer));
      pending.clear();
      connection?.disconnect();
      musicConnection.current = null;
      sound?.pause();
    };
  }, []);

  useEffect(() => {
    if (phase === "login") {
      login.current?.showModal();
      login.current?.focus();
    }
  }, [phase]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const element = stage.current;
    if (phase !== "login" || !viewport || !element) return;

    function syncViewport() {
      if (!viewport || !element) return;
      const keyboardResizesViewport = viewport.scale === 1 && viewport.height < element.clientHeight;
      element.style.setProperty("--sender-visible-top", keyboardResizesViewport ? `${viewport.offsetTop}px` : "");
      element.style.setProperty("--sender-visible-height", keyboardResizesViewport ? `${viewport.height}px` : "");
    }

    syncViewport();
    viewport.addEventListener("resize", syncViewport);
    viewport.addEventListener("scroll", syncViewport);
    return () => {
      viewport.removeEventListener("resize", syncViewport);
      viewport.removeEventListener("scroll", syncViewport);
      element.style.removeProperty("--sender-visible-top");
      element.style.removeProperty("--sender-visible-height");
    };
  }, [phase]);

  function after(delay: number, action: () => void) {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      action();
    }, delay);
    timers.current.add(timer);
    return timer;
  }

  function toggleMute() {
    const next = !mutedNow.current;
    mutedNow.current = next;
    setMuted(next);
    try { localStorage.setItem(muteKey, String(next)); } catch {}
    if (knock.current) knock.current.muted = next;
    musicConnection.current?.sync();
  }

  function knockOnDoor() {
    if (phase !== "ready" || knocking.current) return;
    knocking.current = true;
    setLoadOpenArt(true);

    const sound = knock.current;
    function animateKnock() {
      setPhase("knocking");
      after(knockAnimationMs, () => setPhase("open"));
      after(knockAnimationMs + openDoorHoldMs, () => {
        sound?.pause();
        setPhase("login");
      });
    }

    if (!sound || mutedNow.current) {
      animateKnock();
      return;
    }

    setPhase("starting");
    sound.currentTime = 0;
    sound.volume = 1;
    sound.muted = false;
    // Give the preloaded effect one brief chance to start before animating silently.
    const deadline = after(soundStartBudgetMs, () => {
      sound.pause();
      animateKnock();
    });
    function startAnimation() {
      if (!timers.current.delete(deadline)) return;
      window.clearTimeout(deadline);
      animateKnock();
    }
    void sound.play().then(startAnimation, startAnimation);
  }

  function closeLogin() {
    knocking.current = false;
    setPhase("ready");
    after(0, () => door.current?.focus());
  }

  const open = openArtDecoded && (phase === "open" || phase === "login");

  return (
    <Language.Provider value={lang}>
      <main className={styles.shell} lang={lang === "zh" ? "zh-Hant" : "en"}>
        <div className={styles.stage} ref={stage}>
          <div className={styles.frame} aria-hidden="true">
            <i /><i /><i /><i />
          </div>
          <div className={styles.controls}>
            <LanguageToggle lang={lang} onToggle={toggleLanguage} />
            <button type="button" onClick={toggleMute} aria-pressed={!muted}
              aria-label={lang === "zh" ? "音效" : "Sound"}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9v6h4l5 4V5L8 9H4z" />
                <path d={muted ? "M16 9l5 6m0-6-5 6" : "M16 9c1.5 1.6 1.5 4.4 0 6M18.5 6.5c3 3 3 8 0 11"}
                  fill="none" stroke="currentColor" strokeWidth={muted ? 2 : 1.8} strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className={styles.sceneViewport}>
            <div className={styles.scene}>
              <h1 className={styles.title}>
                <Image src={`/v14/final-art/title.webp`} alt="DigiXmas" width={626} height={191} sizes={titleSizes} preload />
              </h1>
              <p className={styles.subtitle}>{words.subtitle}</p>
              <Image className={styles.pedestal} src={`/v14/final-art/pedestal.webp`} alt="" width={1424} height={667} sizes={pedestalSizes} />
              <div className={styles.house}>
                <Image src="/v14/final-art/house-closed.webp" alt="" width={1800} height={2250}
                  sizes={houseSizes} preload hidden={open} />
                {loadOpenArt && <Image src="/v14/final-art/house-door-open.webp" alt="" width={1800} height={2250}
                  sizes={houseSizes} loading="eager" fetchPriority={phase === "ready" ? "low" : "high"} hidden={!open}
                  onLoad={event => {
                    void event.currentTarget.decode().then(() => setOpenArtDecoded(true), () => {});
                  }} />}
                <p className={styles.hint}>{words.hint}</p>
                <button className={styles.door} ref={door} type="button" disabled={phase !== "ready"}
                  data-starting={phase === "starting"} aria-label={words.hint.replace("\n", " ")}
                  onPointerEnter={event => { if (event.pointerType === "mouse") setLoadOpenArt(true); }}
                  onFocus={() => setLoadOpenArt(true)} onClick={knockOnDoor} />
                <Image className={styles.marks} data-knocking={phase === "knocking"}
                  style={{ animationDuration: `${knockAnimationMs}ms` }}
                  src={`${artwork}/knock-marks.png`} alt="" width={60} height={65}
                  unoptimized loading="eager" fetchPriority="low" />
              </div>
              <ol className={styles.steps}>
                {[words.step1, words.step2, words.step3].map((caption, index) => (
                  <li key={index}>
                    <Image src={`/v14/final-art/landing-step-${index + 1}.webp`} alt=""
                      width={steps[index][0]} height={steps[index][1]} sizes={stepSizes} />
                    <span>{caption}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          {/* The tracks convey atmosphere and interaction feedback. The artwork conveys the same state. */}
          <audio ref={bgm} src="/audio/bgm-main.m4a" loop preload="none" />
          <audio ref={knock} src="/audio/sfx-door-knock-boost.flac" preload="auto" />
          <SenderLogin dialog={login} open={phase === "login"} onClose={closeLogin} />
        </div>
      </main>
    </Language.Provider>
  );
}
