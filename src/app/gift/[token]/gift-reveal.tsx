"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useWords } from "../../studio/controls";
import { playEditorEffect, senderMuted } from "../../studio/editor-audio";
import GiftDialog from "../../studio/gift-dialog";
import { GiftArt, type Gift } from "../../studio/gifts";
import StitchedButton from "../../studio/stitched-button";
import "./gift-reveal.css";

const copy = {
  letter: ["哇，是一封信！", "Ooh, a letter!", "", ""],
  photo: ["是一張照片！", "Aww, a photo!", "", ""],
  bear: ["是 teddy 耶！", "Eep, a teddy bear!", "點一下聽聽看", "Tap to listen"],
  snow: ["哇，是雪花球！", "Wow, a snow globe!", "點一下搖搖看", "Tap to shake"],
  ginger: ["是薑餅人！", "Yum, gingerbread!", "戳戳麵糰吧", "Give the dough a poke"],
} as const;

export default function GiftReveal({ gift, art, onClose, onHang, hung, onShare, sharing, shareBusy, image, onDownload, onBack, notice }: {
  gift: Gift; art: RefObject<HTMLDivElement | null>; onClose: () => void; onHang: () => void; hung: boolean;
  onShare: () => void; sharing: boolean; shareBusy: boolean; image: string; onDownload: () => void; onBack: () => void; notice: string;
}) {
  const { lang, w } = useWords();
  const [step, setStep] = useState(1);
  const [snow, setSnow] = useState(0);
  const [linkNotice, setLinkNotice] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const playing = useRef<number>(0);
  useEffect(() => {
    const track = audio.current;
    const timer = window.setInterval(() => { if (senderMuted()) track?.pause(); }, 100);
    return () => { window.clearInterval(timer); track?.pause(); };
  }, [sharing]);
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
  function interact() {
    if (gift.type === "bear" && audio.current && !senderMuted()) {
      audio.current.currentTime = 0;
      void audio.current.play().catch(() => setLinkNotice(w("無法播放錄音。", "Could not play the recording.")));
    }
    if (gift.type === "snow") { setSnow(value => value + 1); playEditorEffect("sfx-snowglobe-shake"); }
    if (gift.type === "ginger" && step < 4) {
      if (playing.current === step) return;
      playing.current = step;
      playEditorEffect(step === 3 ? "sfx-oven-ding" : `sfx-clay-${step}`);
      setStep(step + 1);
    }
  }
  const interactive = gift.type === "bear" || gift.type === "ginger" || gift.type === "snow";
  return <div className="studio r06-shell" data-lang={lang} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <GiftDialog title={sharing ? w("分享你的禮物", "Share your gift") : w(zh, en)} variant="receiver-reveal" onClose={onClose}>
      {sharing ? <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="r06-share-art" src={image} alt={w("禮物分享圖片", "Gift share image")} />
        <div className="r06-actions">
          <StitchedButton onClick={onDownload}>{w("下載禮物圖片", "Download gift image")}</StitchedButton>
          <button type="button" className="r06-secondary" onClick={() => void shareWebsite()}>{w("分享 DigiXmas", "Share DigiXmas")}</button>
          <button type="button" className="r06-back" onClick={onBack}>{w("‹ 返回", "‹ Back")}</button>
        </div>
      </> : <>
        {enSub && <p>{w(zhSub, enSub)}</p>}
        <div className="r06-art" ref={art}>
          {interactive ? <button className="r06-interactive" type="button" onClick={interact} aria-label={w(zhSub, enSub)} disabled={gift.type === "bear" && !gift.audio}>
            {gift.type === "ginger" && step < 4 ?
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={`/v14/workshop/cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-0${step}.png`} alt="" />
              : <GiftArt gift={gift} thumbnail hideAudio />}
            {gift.type === "snow" && snow > 0 && <span className="falling-snow" key={snow} aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <span key={index}>❄</span>)}</span>}
          </button> : <GiftArt gift={gift} hideAudio />}
        </div>
        {gift.audio && <audio ref={audio} src={gift.audio} preload="none" />}
        <div className="r06-actions">
          <StitchedButton onClick={onHang}>{hung ? w("查看樹上的禮物", "View on the tree") : w("掛到聖誕樹上！", "Hang it on the tree!")}</StitchedButton>
          <button type="button" className="r06-secondary" disabled={shareBusy || (gift.type === "photo" && !gift.photo)} onClick={onShare}>{w("分享禮物", "Share gift")}</button>
        </div>
      </>}
      {(notice || linkNotice) && <p role="status">{notice || linkNotice}</p>}
    </GiftDialog>
  </div>;
}
