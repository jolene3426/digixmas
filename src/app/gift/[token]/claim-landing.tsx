"use client";

import { accountLabel, isWechatAccount } from "@/lib/wechat-account";
import { useEffect, useId, useRef, useState } from "react";
import { useWords } from "../../studio/controls";
import StitchedButton from "../../studio/stitched-button";
import { signIn, signOut } from "next-auth/react";
import SenderLogin, { ModalClose } from "../../sender-landing/sender-login";
import shell from "../../sender-landing/sender-landing.module.css";
import "../../studio/gift-workshop.css";
import "./claim-landing.css";

const drawers = [
  [374, 414, 138, 126, -23, 44, 0, 1], [587, 414, 138, 126, -22, 44, 55, .96],
  [303, 653, 138, 126, -23, 44, 28, 1.04], [662, 653, 138, 126, -22, 44, 82, .93],
  [233, 1011, 138, 125, -22, 43, 40, 1.02], [735, 1011, 138, 125, -22, 43, 92, .95],
  [477, 603, 143, 137, -22, 44, 18, 1.06],
];

function ClaimHouse({ startEarly }: { startEarly: boolean }) {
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
      context.drawImage(image, 0, 0, 1100, 1375);
      const scale = image.naturalWidth / 1100;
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
        context.drawImage(image, x * scale, y * scale, width * scale, height * scale, x + dx * pull, y + dy * pull, width, height);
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
    image.src = startEarly ? "/v14/receiver-calendar/house-countdown-closed.webp" : "/v14/receiver-calendar/house-closed.webp";
    motion.addEventListener("change", start);
    return () => {
      image.onload = null;
      window.cancelAnimationFrame(frame);
      motion.removeEventListener("change", start);
    };
  }, [startEarly]);
  return <canvas ref={canvas} width={834} height={1189} role="img"
    aria-label={w("薑餅屋倒數日曆", "Gingerbread house advent calendar")} />;
}

export default function ClaimLanding({ sender, startEarly, token, accountEmail, busy, message, onClaim }: {
  sender: string | null; startEarly: boolean; token: string; accountEmail?: string; busy: boolean;
  message?: string; onClaim: () => void;
}) {
  const { lang, w } = useWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const confirmationTitle = useId();
  const [switching, setSwitching] = useState(false);
  const returnUrl = `/gift/${encodeURIComponent(token)}`;
  useEffect(() => {
    if (accountEmail && !confirmation.current?.open) openConfirmation();
  }, [accountEmail]);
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
    dialog.current?.focus();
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

  function openConfirmation() {
    confirmation.current?.showModal();
    confirmation.current?.querySelector<HTMLElement>("h2")?.focus();
  }

  return <main ref={stage} className={`${shell.shell} gift-workshop r01-claim`} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <div className="studio r01-content">
      <header>
        <div className="r01-title"><h1 ref={title}>
          {lang === "en" ? <><span>Special delivery</span><span>from {name}!</span></> :
            <><span>醬醬！</span><span>{name}</span><span>給你一份聖誕驚喜！</span></>}
        </h1></div>
        <p>{w("是一個倒數日曆喲", "Looks like a Christmas countdown...")}</p>
      </header>
      <div className="r01-house"><ClaimHouse startEarly={startEarly} /></div>
      {message && !accountEmail && <p className="r01-status" role="status">{message}</p>}
      <StitchedButton disabled={busy} onClick={() => accountEmail ? openConfirmation() : setOpen(true)}>
        {accountEmail ? w("領取吧！", "Claim it!") : w("登入以領取！", "Sign in to claim!")}
      </StitchedButton>
    </div>
    <SenderLogin dialog={dialog} open={open} onClose={() => setOpen(false)} redirectTo={returnUrl} />
    {accountEmail && <dialog ref={confirmation} className={shell.login} aria-labelledby={confirmationTitle}
      onCancel={event => { if (busy || switching) event.preventDefault(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy && !switching) confirmation.current?.close(); }}>
      <div className={`${shell.loginPanel} r02-confirmation`}>
        <ModalClose label={w("關閉", "Close")} disabled={busy || switching} onClick={() => confirmation.current?.close()} />
        <h2 id={confirmationTitle} tabIndex={-1}>{w("確認帳號", "Is this you?")}</h2>
        <div className="r02-account">
          <p>{w("目前登入帳號", "Signed in as")}</p>
          <p>{accountLabel(accountEmail)}</p>
          <p>{w("這份驚喜只能綁定一個帳號", "The surprise can only be claimed once")}</p>
        </div>
        <div className="studio r02-actions"><StitchedButton disabled={busy || switching} onClick={onClaim}>{w("確認領取", "Confirm & claim")}</StitchedButton></div>
        <button type="button" className={`${shell.close} r02-switch`} disabled={busy || switching} onClick={async () => {
          setSwitching(true);
          try {
            if (isWechatAccount(accountEmail) || /MicroMessenger/i.test(navigator.userAgent)) await signOut({ redirectTo: returnUrl });
            else await signIn("google", { redirectTo: returnUrl }, { prompt: "select_account" }); }
          finally { setSwitching(false); }
        }}>{w("切換帳號", "Switch account")}</button>
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>}
  </main>;
}
