"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useWords } from "../../studio/controls";
import { pauseForPreview, playEditorEffect, senderMuted } from "../../studio/editor-audio";
import GiftDialog from "../../studio/gift-dialog";
import { GiftArt, type Gift } from "../../studio/gifts";
import StitchedButton from "../../studio/stitched-button";
import { usePreparedEditorEffects } from "../../studio/prepared-editor-effects";
import artworkBounds from "./reopened-artwork-bounds.json";
import "./gift-reveal.css";

const reopenedPrompts = {
  bear: ["點一下，聽聽看", "Tap to listen"],
  snow: ["點一下，搖一搖", "Tap to shake"],
  ginger: ["點一下，戳戳看", "Tap to poke"],
} as const;

function reopenedArtworkStyle(gift: Gift): CSSProperties {
  const asset = gift.type === "letter" ? `letter-0${(gift.paper ?? 0) + 1}.png`
    : gift.type === "photo" ? `polaroid-0${(gift.frame ?? 0) + 1}.png`
    : gift.type === "bear" ? "teddybear.png"
    : gift.type === "snow" ? "snow-globe.png"
    : `cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-04.png`;
  // Original 520 × 650 assets. Bounds include every nonzero alpha pixel.
  const [left, top, right, bottom, centerAdjustment] = artworkBounds[asset as keyof typeof artworkBounds];
  const width = right - left, height = bottom - top;
  return {
    "--visible-ratio": width / height,
    // Faint edge pixels count toward size without pulling the visible shape off center.
    "--optical-shift": `${100 * centerAdjustment / width}%`,
    "--asset-width": `${52000 / width}%`,
    "--asset-height": `${65000 / height}%`,
    "--asset-left": `${-100 * left / width}%`,
    "--asset-top": `${-100 * top / height}%`,
  } as CSSProperties;
}

const copy = {
  letter: ["哇，是一封信！", "Ooh, a letter!", "", ""],
  photo: ["是一張照片！", "Aww, a photo!", "", ""],
  bear: ["是 teddy 耶！", "Eep, a teddy bear!", "點一下聽聽看", "Tap to listen"],
  snow: ["哇，是雪花球！", "Wow, a snow globe!", "點一下搖搖看", "Tap to shake"],
  ginger: ["是薑餅人！", "Yum, gingerbread!", "戳戳麵糰吧", "Give the dough a poke"],
} as const;

const giftMotion = {
  snow: { duration: 650, easing: "ease-in-out", first: .25, second: .75, a: "rotate(-5deg)", b: "rotate(5deg)" },
  ginger: { duration: 460, easing: "ease-out", first: .35, second: .65, a: "scale(1.15, .76)", b: "scale(.94, 1.08)" },
} as const;

function animateGift(button: HTMLElement, kind: keyof typeof giftMotion) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { duration, easing, first, second, a, b } = giftMotion[kind];
  return button.animate?.([
    { transform: "none", easing },
    { transform: a, offset: first, easing },
    { transform: b, offset: second, easing },
    { transform: "none" },
  ], { duration });
}

type GiftRevealProps = {
  gift: Gift;
  angle: number;
  art?: RefObject<HTMLDivElement | null>;
  onClose?: () => void;
} & ({
  mode: "sender-preview" | "tree";
} | {
  mode?: "receiver";
  onHang: () => void;
  onShare: () => void;
  onArtworkChange: () => void;
  shareBusy: boolean;
  notice: string;
});

export default function GiftReveal(props: GiftRevealProps) {
  const { gift, angle, art, onClose, mode } = props;
  const preview = mode === "sender-preview";
  const receiver = "onHang" in props ? props : undefined;
  const reopened = !receiver;
  const onArtworkChange = receiver?.onArtworkChange;
  const { lang, w } = useWords();
  const effects = usePreparedEditorEffects(gift.type, reopened);
  const [step, setStep] = useState(1);
  const [snow, setSnow] = useState(0);
  const [linkNotice, setLinkNotice] = useState("");
  const [showAudioHint, setShowAudioHint] = useState(false);
  const audioHintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const audio = useRef<HTMLAudioElement>(null);
  const playing = useRef<number>(0);
  const globe = useRef<HTMLButtonElement>(null);
  const gingerbread = useRef<HTMLButtonElement>(null);
  const motion = useRef<Animation | undefined>(undefined);
  useEffect(() => () => motion.current?.cancel(), []);

  useEffect(() => {
    const track = audio.current;
    const timer = window.setInterval(() => { if (senderMuted()) track?.pause(); }, 100);
    return () => { window.clearInterval(timer); track?.pause(); pauseForPreview(false); };
  }, []);
  useEffect(() => () => clearTimeout(audioHintTimer.current), []);
  useEffect(() => {
    if (gift.type !== "snow") return;
    let lastShake = 0;
    const shake = (event: DeviceMotionEvent) => {
      const { x, y, z } = event.acceleration ?? {};
      if (!x && !y && !z || Math.hypot(x ?? 0, y ?? 0, z ?? 0) < 12 || event.timeStamp - lastShake < 650) return;
      lastShake = event.timeStamp;
      onArtworkChange?.();
      motion.current?.cancel();
      if (globe.current) motion.current = animateGift(globe.current, "snow");
      setSnow(value => value + 1);
      playEditorEffect("sfx-snowglobe-shake", effects.current);
    };
    window.addEventListener("devicemotion", shake);
    return () => window.removeEventListener("devicemotion", shake);
  }, [effects, gift.type, onArtworkChange]);
  const [zh, en, zhSub, enSub] = copy[gift.type];
  function interact(event: React.MouseEvent<HTMLButtonElement>) {
    onArtworkChange?.();
    if (gift.type === "bear" && audio.current) {
      if (senderMuted()) {
        clearTimeout(audioHintTimer.current);
        setShowAudioHint(true);
        audioHintTimer.current = setTimeout(() => setShowAudioHint(false), 2500);
        return;
      }
      clearTimeout(audioHintTimer.current);
      setShowAudioHint(false);
      setLinkNotice("");
      audio.current.currentTime = 0;
      pauseForPreview(true);
      void audio.current.play().catch(() => { pauseForPreview(false); setLinkNotice(w("無法播放錄音。", "Could not play the recording.")); });
    }
    if (gift.type === "snow") {
      const motionPermission = window.DeviceMotionEvent as typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
      if (motionPermission?.requestPermission) void motionPermission.requestPermission().catch(() => {});
      motion.current?.cancel();
      motion.current = animateGift(event.currentTarget, "snow");
      setSnow(value => value + 1);
      playEditorEffect("sfx-snowglobe-shake", effects.current);
    }
    if (gift.type === "ginger" && reopened) {
      motion.current?.cancel();
      motion.current = animateGift(event.currentTarget, "ginger");
      playEditorEffect("sfx-clay-1", effects.current);
    }
    if (gift.type === "ginger" && !reopened && step < 4) {
      if (playing.current === step) return;
      playing.current = step;
      playEditorEffect(step === 3 ? "sfx-oven-ding" : `sfx-clay-${step}`, effects.current);
      setStep(step + 1);
    }
  }
  const kind = gift.type;
  const interactive = kind === "bear" || kind === "ginger" || kind === "snow";
  const prompt = interactive && reopened ? w(reopenedPrompts[kind][0], reopenedPrompts[kind][1]) : "";
  const snowflakes = gift.type === "snow" && snow > 0 && <span className="falling-snow" key={snow} aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} style={{ left: `${24 + (index * 17) % 53}%`, top: `${20 + (index * 11) % 30}%` }} />)}</span>;
  const previewGingerbread = preview && kind === "ginger";
  const reopenedArtwork = reopened && <div className="r07-pop-viewport">
    <div className="r07-pop-art">
      <GiftArt gift={gift} thumbnail={interactive} hideAudio captionInFrame accessibleLetter />
      {snowflakes}
    </div>
  </div>;
  return <div className="studio r06-shell" data-lang={lang} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <GiftDialog title={w(zh, en)} variant={preview ? "receiver-reveal v15-tree-gift v15-sender-gift-preview" : reopened ? "receiver-reveal v15-tree-gift" : "receiver-reveal"} onClose={onClose} dismissOutside={!!onClose}>
        {enSub && !reopened && <p className="r06-subtitle" aria-live={kind === "bear" ? "polite" : undefined}>{kind === "bear" && showAudioHint ? w("記得打開右上角的聲音喔", "Turn on sound in the top right") : w(zhSub, enSub)}</p>}
        {reopened ? <>
          <div className="r07-pop-stage">
            <div className="r06-art" ref={art} style={{ ...reopenedArtworkStyle(gift), rotate: angle + "deg" }} data-gift={gift.type}>
              {interactive ? <button className="r06-interactive" type="button" ref={kind === "snow" ? globe : previewGingerbread ? gingerbread : undefined} onClick={interact} aria-label={prompt} disabled={gift.type === "bear" && !gift.audio}>
                {reopenedArtwork}
              </button> : reopenedArtwork}
            </div>
          </div>
          {previewGingerbread ? <button type="button" className="r07-gift-prompt r07-poke-prompt"
            onClick={() => gingerbread.current?.click()}>{prompt}</button> : prompt && <p className="r07-gift-prompt" aria-live="polite">
            {kind === "bear" && showAudioHint ? w("記得打開右上角的聲音喔", "Turn on sound in the top right") : prompt}
          </p>}
        </> : <div className="r06-art" ref={art} style={{ rotate: angle + "deg" }} data-gift={gift.type}>
          {interactive ? <button className="r06-interactive" type="button" ref={gift.type === "snow" ? globe : undefined} onClick={interact} aria-label={w(zhSub, enSub)} disabled={gift.type === "bear" && !gift.audio}>
            {gift.type === "ginger" && step < 4 ?
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={`/v14/workshop/cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-0${step}.png`} alt="" />
              : <GiftArt gift={gift} thumbnail hideAudio />}
            {snowflakes}
          </button> : <GiftArt gift={gift} hideAudio captionInFrame />}
        </div>}
        {gift.audio && <audio ref={audio} src={gift.audio} onEnded={() => pauseForPreview(false)} onPause={() => pauseForPreview(false)} preload={reopened ? "metadata" : "none"} />}
        {receiver && <div className="r06-actions">
          <StitchedButton onClick={receiver.onHang}>{w("把禮物掛到樹上", "Hang the gift on the tree")}</StitchedButton>
          <button type="button" className="r06-secondary" disabled={receiver.shareBusy || (gift.type === "photo" && !gift.photo)} onClick={receiver.onShare}>{receiver.shareBusy ? w("準備分享圖片中…", "Preparing image…") : w("分享", "Share")}</button>
        </div>}
      {(receiver?.notice || linkNotice) && <p className={reopened ? "r07-gift-status" : undefined} role="status">{receiver?.notice || linkNotice}</p>}
    </GiftDialog>
  </div>;
}
