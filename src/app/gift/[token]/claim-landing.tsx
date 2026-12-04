"use client";

import { useEffect, useRef, useState } from "react";
import { useWords } from "../../studio/controls";
import StitchedButton from "../../studio/stitched-button";
import SenderLogin from "../../sender-landing/sender-login";
import shell from "../../sender-landing/sender-landing.module.css";
import "../../studio/gift-workshop.css";
import "./claim-landing.css";

const house = "/v14/receiver-claim-house.png";
const drawers = [
  [374, 414, 138, 126, -23, 44, 0, 1], [587, 414, 138, 126, -22, 44, 55, .96],
  [303, 653, 138, 126, -23, 44, 28, 1.04], [662, 653, 138, 126, -22, 44, 82, .93],
  [233, 1011, 138, 125, -22, 43, 40, 1.02], [735, 1011, 138, 125, -22, 43, 92, .95],
  [477, 603, 143, 137, -22, 44, 18, 1.06],
];

function ClaimHouse() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { w } = useWords();
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const image = new Image();
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let previousMoving = false;
    function draw(phase: number) {
      if (!context) return;
      context.clearRect(0, 0, 834, 1189);
      context.save();
      context.translate(-133, -89);
      context.drawImage(image, 0, 0);
      for (const [x, y, width, height, dx, dy, delay, amplitude] of drawers) {
        const time = phase - delay;
        if (time < 0 || time >= 800) continue;
        const pull = .075 * (.5 - .5 * Math.cos(Math.PI * time / 800)) * amplitude;
        context.save();
        context.beginPath();
        context.rect(x - 4, y - 2, width + 8, height + 9);
        context.clip();
        context.fillStyle = "#69412a";
        context.fillRect(x, y, width, height);
        context.drawImage(image, x, y, width, height, x + dx * pull, y + dy * pull, width, height);
        context.restore();
      }
      context.restore();
    }
    function start() {
      window.cancelAnimationFrame(frame);
      if (!image.complete || !image.naturalWidth) return;
      draw(-1);
      if (motion.matches) return;
      const started = performance.now();
      function animate(now: number) {
        const phase = (now - started) % 2000;
        const moving = phase < 892;
        if (moving || previousMoving) draw(moving ? phase : -1);
        previousMoving = moving;
        frame = window.requestAnimationFrame(animate);
      }
      frame = window.requestAnimationFrame(animate);
    }
    image.onload = start;
    image.src = house;
    motion.addEventListener("change", start);
    return () => {
      image.onload = null;
      window.cancelAnimationFrame(frame);
      motion.removeEventListener("change", start);
    };
  }, []);
  return <canvas ref={canvas} width={834} height={1189} role="img"
    aria-label={w("薑餅屋倒數日曆", "Gingerbread house advent calendar")} />;
}

export default function ClaimLanding({ sender, token, signedIn, busy, message, onClaim }: {
  sender: string | null; token: string; signedIn: boolean; busy: boolean;
  message?: string; onClaim: () => void;
}) {
  const { lang, w } = useWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const stage = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const name = sender || w("有人", "someone special");

  useEffect(() => {
    const heading = title.current;
    if (!heading) return;
    const fit = () => {
      heading.style.fontSize = "";
      const max = parseFloat(getComputedStyle(heading).fontSize);
      for (let size = max; (heading.offsetHeight > heading.parentElement!.clientHeight ||
        Array.from(heading.children).some(line => line.scrollWidth > line.clientWidth)) && size > 16;) {
        size -= .5;
        heading.style.fontSize = `${size}px`;
      }
    };
    fit();
    void document.fonts.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [lang, name]);

  useEffect(() => {
    if (!open) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    const viewport = window.visualViewport;
    const element = stage.current;
    if (!viewport || !element) return;
    const sync = () => {
      const resized = viewport.scale === 1 && viewport.height < element.clientHeight;
      element.style.setProperty("--sender-visible-height", resized ? `${viewport.height}px` : "");
      element.style.setProperty("--sender-visible-top", resized ? `${viewport.offsetTop}px` : "");
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      element.style.removeProperty("--sender-visible-height");
      element.style.removeProperty("--sender-visible-top");
    };
  }, [open]);

  return <main ref={stage} className={`${shell.shell} gift-workshop r01-claim`} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <div className="studio r01-content">
      <header>
        <div className="r01-title"><h1 ref={title}>
          {lang === "en" ? <><span>Special delivery</span><span>from {name}!</span></> :
            <><span>醬醬！</span><span>{name} 給你一份聖誕驚喜</span></>}
        </h1></div>
        <p>{w("是一個倒數日曆喲", "Looks like a Christmas countdown...")}</p>
      </header>
      <div className="r01-house"><ClaimHouse /></div>
      {message && <p className="r01-status" role="status">{message}</p>}
      <StitchedButton disabled={busy} onClick={() => signedIn ? onClaim() : setOpen(true)}>
        {w("領取吧！", "Claim it!")}
      </StitchedButton>
    </div>
    <SenderLogin dialog={dialog} open={open} onClose={() => setOpen(false)} redirectTo={`/gift/${encodeURIComponent(token)}`}
      onStarting={() => { try { sessionStorage.setItem("digixmas-pending-claim", token); } catch {} }} />
  </main>;
}
