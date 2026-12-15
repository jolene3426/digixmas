"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Language, LanguageToggle, useLanguagePreference } from "../studio/controls";
import { connectBackgroundMusic } from "../studio/editor-audio";
import GiftDialog from "../studio/gift-dialog";
import StitchedButton from "../studio/stitched-button";
import "../studio/gift-workshop.css";
import HomeAnalytics from "./home-analytics";
import SenderLogin from "./sender-login";
import { copy } from "./copy";
import styles from "./sender-landing.module.css";

const artwork = "/v14/sender-landing";
const muteKey = "digixmas-muted";
const knockAnimationMs = 1150;
const openDoorHoldMs = 600;
const titleSizes = "min(66.5vw, 30.7dvh)";
const pedestalSizes = "min(76.7vw, 35.4dvh)";
const houseSizes = "min(79.3vw, 36.7dvh)";
// The third asset has extra transparent space below its artwork.
const steps = [[736, 597, 122], [786, 549, 120], [740, 821, 130]] as const;

type Phase = "ready" | "starting" | "knocking" | "open" | "login" | "direct-login";

export default function SenderLanding() {
  const { lang, toggleLanguage } = useLanguagePreference();
  const words = copy[lang];
  const [phase, setPhase] = useState<Phase>("ready");
  const loginOpen = phase === "login" || phase === "direct-login";
  const [loadOpenArt, setLoadOpenArt] = useState(false);
  const [openArtDecoded, setOpenArtDecoded] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const instructionsButton = useRef<HTMLButtonElement>(null);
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

  useLayoutEffect(() => {
    if (loginOpen) {
      login.current?.showModal();
      login.current?.focus();
    }
  }, [loginOpen]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const element = stage.current;
    if (!loginOpen || !viewport || !element) return;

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
  }, [loginOpen]);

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
    setInstructionsOpen(false);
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

    sound.currentTime = 0;
    sound.volume = 1;
    sound.muted = false;
    // Animate immediately and let the knock play out. Pausing on a short
    // start deadline silenced the effect on phones where play() settles late.
    animateKnock();
    void sound.play().catch(() => {});
  }

  function startFromInstructions() {
    if (phase !== "ready") return;
    setInstructionsOpen(false);
    setPhase("direct-login");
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
                <Image src="/v14/sender-landing/gingerbread-house-closed.webp" alt="" width={1800} height={2250}
                  sizes={houseSizes} preload hidden={open} />
                {loadOpenArt && <Image src="/v14/sender-landing/gingerbread-house-door-open.webp" alt="" width={1800} height={2250}
                  sizes={houseSizes} loading="eager" fetchPriority={phase === "ready" ? "low" : "high"} hidden={!open}
                  onLoad={event => {
                    void event.currentTarget.decode().then(() => setOpenArtDecoded(true), () => {});
                  }} />}
                <button className={styles.door} ref={door} type="button" disabled={phase !== "ready"}
                  data-starting={phase === "starting"} aria-label={words.houseLabel}
                  onPointerEnter={event => { if (event.pointerType === "mouse") setLoadOpenArt(true); }}
                  onFocus={() => setLoadOpenArt(true)} onClick={knockOnDoor} />
                <Image className={styles.marks} data-knocking={phase === "knocking"}
                  style={{ animationDuration: `${knockAnimationMs}ms` }}
                  src={`${artwork}/knock-marks.png`} alt="" width={60} height={65}
                  unoptimized loading="eager" fetchPriority="low" />
              </div>
              <div className={`studio ${styles.actions}`}>
                <StitchedButton standalone className="v15-action" disabled={phase !== "ready"} onClick={knockOnDoor}>{words.start}</StitchedButton>
                <button ref={instructionsButton} type="button" className="v15-outline"
                  disabled={phase !== "ready"} aria-haspopup="dialog" onClick={() => setInstructionsOpen(true)}>
                  {words.instructions}
                </button>
              </div>
            </div>
          </div>
          {/* The tracks convey atmosphere and interaction feedback. The artwork conveys the same state. */}
          <audio ref={bgm} src="/audio/bgm-main.m4a" loop preload="none" />
          <audio ref={knock} src="/audio/sfx-door-knock-boost.flac" preload="auto" />
          {instructionsOpen && <div className={`studio ${styles.instructions}`} data-lang={lang}>
            <GiftDialog title={words.instructions} variant="landing-instructions" dismissOutside onClose={() => {
              setInstructionsOpen(false);
              after(0, () => instructionsButton.current?.focus());
            }}>
              <div className={styles.instructionScroll} tabIndex={0} role="region" aria-label={words.instructions}>
                {words.steps.map(([heading, description], index) => (
                  <section className={styles.instructionStep} key={index}>
                    <h3>#{index + 1} {heading}</h3>
                    <Image src={`/v14/final-art/landing-step-${index + 1}.webp`} alt=""
                      width={steps[index][0]} height={steps[index][1]}
                      sizes={`${Math.ceil(steps[index][0] * steps[index][2] / steps[index][1])}px`}
                      style={{ height: steps[index][2] }} />
                    <p>{description}</p>
                  </section>
                ))}
              </div>
              <footer><StitchedButton standalone className="v15-action" onClick={startFromInstructions}>{words.start}</StitchedButton></footer>
            </GiftDialog>
          </div>}
          <SenderLogin dialog={login} open={loginOpen} onClose={closeLogin} />
          <HomeAnalytics />
        </div>
      </main>
    </Language.Provider>
  );
}
