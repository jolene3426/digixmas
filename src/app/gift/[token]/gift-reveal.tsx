"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useWords } from "../../studio/controls";
import { playEditorEffect, senderMuted } from "../../studio/editor-audio";
import GiftDialog from "../../studio/gift-dialog";
import { GiftArt, type Gift } from "../../studio/gifts";
import StitchedButton from "../../studio/stitched-button";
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

export default function GiftReveal({ gift, art, onClose, onHang, hung, onShare, sharing, shareBusy, image, onDownload, onBack, notice, treeGift }: {
  gift: Gift; art: RefObject<HTMLDivElement | null>; onClose: () => void; onHang: () => void; hung: boolean;
  onShare: () => void; sharing: boolean; shareBusy: boolean; image: string; onDownload: () => void; onBack: () => void; notice: string; treeGift?: boolean;
}) {
  const { lang, w } = useWords();
  const [step, setStep] = useState(1);
  const [snow, setSnow] = useState(0);
  const [linkNotice, setLinkNotice] = useState("");
  const [showAudioHint, setShowAudioHint] = useState(false);
  const audioHintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const audio = useRef<HTMLAudioElement>(null);
  const playing = useRef<number>(0);
  const globe = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = globe.current;
    if (!treeGift || !snow || !button) return;
    button.classList.remove("r07-shake");
    void button.offsetWidth;
    button.classList.add("r07-shake");
  }, [snow, treeGift]);
  useEffect(() => {
    const track = audio.current;
    const timer = window.setInterval(() => { if (senderMuted()) track?.pause(); }, 100);
    return () => { window.clearInterval(timer); track?.pause(); };
  }, [sharing]);
  useEffect(() => () => clearTimeout(audioHintTimer.current), []);
  const [zh, en, zhSub, enSub] = copy[gift.type];
  async function shareWebsite() {
    const url = "https://digi-xmas.com";
    try {
      if (navigator.share) await navigator.share({ title: "DigiXmas", url });
      else {
        await navigator.clipboard.writeText(url);
        setLinkNotice(w("已複製！", "Link copied!"));
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setLinkNotice(w("無法分享，請重試。", "Could not share. Try again."));
    }
  }
  function interact(event: React.MouseEvent<HTMLButtonElement>) {
    if (gift.type === "bear" && audio.current) {
      if (senderMuted()) {
        if (treeGift) {
          clearTimeout(audioHintTimer.current);
          setShowAudioHint(true);
          audioHintTimer.current = setTimeout(() => setShowAudioHint(false), 2500);
        }
        return;
      }
      clearTimeout(audioHintTimer.current);
      setShowAudioHint(false);
      setLinkNotice("");
      audio.current.currentTime = 0;
      void audio.current.play().catch(() => setLinkNotice(w("無法播放錄音。", "Could not play the recording.")));
    }
    if (gift.type === "snow") {
      setSnow(value => value + 1); playEditorEffect("sfx-snowglobe-shake");
    }
    if (gift.type === "ginger" && treeGift) {
      const button=event.currentTarget;
      button.classList.remove("r07-poke");void button.offsetWidth;button.classList.add("r07-poke");
      playEditorEffect("sfx-clay-1");
    }
    if (gift.type === "ginger" && !treeGift && step < 4) {
      if (playing.current === step) return;
      playing.current = step;
      playEditorEffect(step === 3 ? "sfx-oven-ding" : `sfx-clay-${step}`);
      setStep(step + 1);
    }
  }
  const kind = gift.type;
  const interactive = kind === "bear" || kind === "ginger" || kind === "snow";
  const prompt = interactive && treeGift ? w(reopenedPrompts[kind][0], reopenedPrompts[kind][1]) : "";
  const snowflakes = gift.type === "snow" && snow > 0 && <span className="falling-snow" key={snow} aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <span key={index}>❄</span>)}</span>;
  const reopenedArtwork = treeGift && <div className="r07-pop-viewport">
    <div className="r07-pop-art">
      <GiftArt gift={gift} thumbnail={interactive} hideAudio captionInFrame accessibleLetter />
      {snowflakes}
    </div>
  </div>;
  return <div className="studio r06-shell" data-lang={lang} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <GiftDialog title={sharing ? w("分享你的禮物", "Share your gift") : w(zh, en)} variant={treeGift ? "receiver-reveal v15-tree-gift" : "receiver-reveal"} onClose={onClose} dismissOutside={treeGift}>
      {sharing ? <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="r06-share-art" src={image} alt={w("禮物分享圖片", "Gift share image")} />
        <div className="r06-actions">
          <StitchedButton onClick={onDownload}>{w("下載禮物圖片", "Download gift image")}</StitchedButton>
          <button type="button" className="r06-secondary" onClick={() => void shareWebsite()}>{w("分享 DigiXmas", "Share DigiXmas")}</button>
          <button type="button" className="r06-back" onClick={onBack}>{w("‹ 返回", "‹ Back")}</button>
        </div>
      </> : <>
        {enSub && !treeGift && <p>{w(zhSub, enSub)}</p>}
        {treeGift ? <>
          <div className="r07-pop-stage">
            <div className="r06-art" ref={art} style={reopenedArtworkStyle(gift)} data-gift={gift.type}>
              {interactive ? <button className="r06-interactive" type="button" ref={gift.type === "snow" ? globe : undefined} onClick={interact} aria-label={prompt} disabled={gift.type === "bear" && !gift.audio}>
                {reopenedArtwork}
              </button> : reopenedArtwork}
            </div>
          </div>
          {prompt && <p className="r07-gift-prompt" aria-live="polite">
            {kind === "bear" && showAudioHint ? w("記得打開右上角的聲音喔", "Turn on sound in the top right") : prompt}
          </p>}
        </> : <div className="r06-art" ref={art}>
          {interactive ? <button className="r06-interactive" type="button" onClick={interact} aria-label={w(zhSub, enSub)} disabled={gift.type === "bear" && !gift.audio}>
            {gift.type === "ginger" && step < 4 ?
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={`/v14/workshop/cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-0${step}.png`} alt="" />
              : <GiftArt gift={gift} thumbnail hideAudio />}
            {snowflakes}
          </button> : <GiftArt gift={gift} hideAudio />}
        </div>}
        {gift.audio && <audio ref={audio} src={gift.audio} preload={treeGift ? "metadata" : "none"} />}
        {!treeGift && <div className="r06-actions">
          <StitchedButton onClick={onHang}>{hung ? w("查看樹上的禮物", "View on the tree") : w("掛到聖誕樹上！", "Hang it on the tree!")}</StitchedButton>
          <button type="button" className="r06-secondary" disabled={shareBusy || (gift.type === "photo" && !gift.photo)} onClick={onShare}>{w("分享禮物", "Share gift")}</button>
        </div>}
      </>}
      {(notice || linkNotice) && <p className={treeGift ? "r07-gift-status" : undefined} role="status">{notice || linkNotice}</p>}
    </GiftDialog>
  </div>;
}
