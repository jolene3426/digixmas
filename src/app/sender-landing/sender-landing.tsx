"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Language, useLanguagePreference } from "../studio/controls";
import GoogleEntry, { type LegalDialogProps } from "../studio/google-entry";
import { copy } from "./copy";
import styles from "./sender-landing.module.css";

const artwork = "/v14/sender-landing";
const muteKey = "digixmas-muted";
const knockDuration = 816;
const steps = [[745, 597], [806, 570], [751, 771]] as const;

type Phase = "hint" | "ready" | "knocking" | "open" | "login";

function ModalClose({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className={styles.modalTop}>
      <button type="button" className={styles.close} onClick={onClick} aria-label={label}>×</button>
    </div>
  );
}

function SenderLegalDialog({ title, closeLabel, onClose, children }: LegalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog className={styles.legal} ref={dialog} onClose={event => {
      event.stopPropagation();
      onClose();
    }} aria-label={title}>
      <div className={styles.legalPanel}>
        <ModalClose label={closeLabel} onClick={() => dialog.current?.close()} />
        <div className={styles.legalContent} tabIndex={0} role="region" aria-label={title}>
          {children}
        </div>
      </div>
    </dialog>
  );
}

export default function SenderLanding() {
  const { lang, toggleLanguage } = useLanguagePreference();
  const words = copy[lang];
  const [phase, setPhase] = useState<Phase>("hint");
  const [showMarks, setShowMarks] = useState(false);
  const [muted, setMuted] = useState(false);
  const mutedNow = useRef(false);
  const gestureSeen = useRef(false);
  const knocking = useRef(false);
  const timers = useRef(new Set<number>());
  const stage = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLParagraphElement>(null);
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
    if (!gestureSeen.current) {
      mutedNow.current = savedMute;
      const syncMute = window.setTimeout(() => setMuted(mutedNow.current), 0);
      pending.add(syncMute);
    }
    return () => {
      pending.forEach(timer => window.clearTimeout(timer));
      pending.clear();
      music?.pause();
      sound?.pause();
      if (sound) sound.onended = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const animations = hint.current?.getAnimations() ?? [];
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (active) setPhase(current => current === "hint" ? "ready" : current);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (phase === "login") login.current?.showModal();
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

  function startMusic() {
    if (!bgm.current || mutedNow.current) return;
    bgm.current.volume = 0.15;
    void bgm.current.play().catch(() => {});
  }

  function unlockAudio() {
    if (gestureSeen.current) return;
    gestureSeen.current = true;
    startMusic();
  }

  function toggleMute() {
    const next = !mutedNow.current;
    mutedNow.current = next;
    setMuted(next);
    try { localStorage.setItem(muteKey, String(next)); } catch {}
    if (knock.current) knock.current.muted = next;
    if (next) bgm.current?.pause();
    else startMusic();
  }

  function knockOnDoor() {
    if (phase !== "ready" || knocking.current) return;
    knocking.current = true;
    setPhase("knocking");
    setShowMarks(true);
    after(1500, () => setShowMarks(false));

    const sound = knock.current;
    const started = performance.now();
    let completed = false;
    const watchdog = sound && !mutedNow.current ? after(5000, finishKnock) : undefined;
    function finishKnock() {
      if (completed) return;
      completed = true;
      if (watchdog !== undefined) {
        window.clearTimeout(watchdog);
        timers.current.delete(watchdog);
      }
      if (sound) sound.onended = null;
      after(1500, () => {
        setPhase("open");
        after(650, () => setPhase("login"));
      });
    }

    if (mutedNow.current || !sound) {
      after(knockDuration, finishKnock);
      return;
    }
    sound.currentTime = 0;
    sound.volume = 1;
    sound.muted = false;
    sound.onended = finishKnock;
    void sound.play().catch(() => {
      after(Math.max(0, knockDuration - (performance.now() - started)), finishKnock);
    });
  }

  function closeLogin() {
    knocking.current = false;
    setPhase("ready");
    after(0, () => door.current?.focus());
  }

  const open = phase === "open" || phase === "login";

  return (
    <Language.Provider value={lang}>
      <main className={styles.shell} lang={lang === "zh" ? "zh-Hant" : "en"}
        onClickCapture={unlockAudio} onKeyDownCapture={unlockAudio}>
        <div className={styles.stage} ref={stage}>
          <div className={styles.frame} aria-hidden="true">
            <i /><i /><i /><i />
          </div>
          <div className={styles.controls}>
            <button type="button" onClick={toggleLanguage} aria-pressed={lang === "en"} aria-label={lang === "zh" ? "切換至英文" : "Switch to Chinese"}>
              {lang === "zh" ? "EN" : "CN"}
            </button>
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
                <Image src={`${artwork}/title.webp`} alt="DigiXmas" width={626} height={191} sizes="261px" preload />
              </h1>
              <p className={styles.subtitle}>{words.subtitle}</p>
              <Image className={styles.pedestal} src={`${artwork}/pedestal.webp`} alt="" width={1424} height={667} sizes="301px" />
              <div className={styles.house}>
                <Image src={`${artwork}/house-closed.webp`} alt="" width={1800} height={2250} sizes="312px" preload hidden={open} />
                <Image src={`${artwork}/house-door-open.webp`} alt="" width={1800} height={2250} sizes="312px" loading="eager" hidden={!open} />
                <p className={styles.hint} ref={hint}>{words.hint}</p>
                <button className={styles.door} ref={door} type="button" disabled={phase !== "ready"}
                  aria-label={words.hint.replace("\n", " ")} onClick={knockOnDoor} />
                {showMarks && <Image className={styles.marks} src={`${artwork}/knock-marks.png`} alt="" width={60} height={65} sizes="25px" />}
              </div>
              <ol className={styles.steps}>
                {[words.step1, words.step2, words.step3].map((caption, index) => (
                  <li key={index}>
                    <Image src={`${artwork}/landing-instructions${index + 1}.webp`} alt=""
                      width={steps[index][0]} height={steps[index][1]} sizes="106px" />
                    <span>{caption}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          {/* The tracks convey atmosphere and interaction feedback. The artwork conveys the same state. */}
          <audio ref={bgm} src="/audio/bgm-main.mp3" loop preload="none" />
          <audio ref={knock} src="/audio/sfx-door-knock.mp3" preload="auto" />
          <dialog className={styles.login} ref={login} onClose={closeLogin} aria-labelledby="sender-login-title">
            <div className={styles.loginPanel}>
              <ModalClose label={lang === "zh" ? "關閉登入視窗" : "Close login"}
                onClick={() => login.current?.close()} />
              <h2 id="sender-login-title">{words.login}</h2>
              {phase === "login" && <GoogleEntry requireName LegalDialog={SenderLegalDialog} />}
            </div>
          </dialog>
        </div>
      </main>
    </Language.Provider>
  );
}
