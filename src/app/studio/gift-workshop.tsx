"use client";

/* eslint-disable @next/next/no-img-element */
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import { DragHandle } from "./drag-handle";
import { GiftArt, labels, type Gift } from "./gifts";
import artworkHulls from "./workshop-artwork.json";
import { fitVisibleArtwork } from "./visible-artwork";
import "./gift-workshop.css";

const decor = [
  [1, 371, 188, 127.80826271186442, .75, -25],
  [2, 28, 237, 74.10381355932203, .80, 0],
  [3, 364, 514, 99.4989406779661, .72, 15],
  [4, 57, 105, 49.95762711864406, .77, -5],
  [6, 372, 719, 68.6917372881356, .65, 0],
  [7, 33, 579, 83.6790254237288, .80, 0],
];

export function giftArtworkHull(gift: Gift) {
  const pos = `0${(gift.paper ?? gift.frame ?? 0) + 1}`;
  const file = gift.type === "photo" ? `polaroid-${pos}.png` :
    gift.type === "letter" ? `letter-${pos}.png` :
      gift.type === "bear" ? "teddybear.png" : gift.type === "snow" ? "snow-globe.png" :
        `cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-04.png`;
  return (artworkHulls as Record<string, number[][]>)[file];
}

export function thumbnailTransform(gift: Gift, index: number, arrange = false) {
  const points = giftArtworkHull(gift);
  if (!points) return undefined;
  const tilt = index % 2 === 0 ? -14.25 : 14.25;
  if (arrange) return fitVisibleArtwork(points, tilt, .88, .88);
  // Keep V15's optical emphasis for paper gifts, including the Polaroid.
  const targetHeight = 1.2 * .96 * (gift.type === "letter" || gift.type === "photo" ? 1.12 : 1);
  return fitVisibleArtwork(points, tilt, targetHeight, 1.1 / .88);
}

export function WorkshopBackdrop({ arrange = false, decorations = true }: { arrange?: boolean; decorations?: boolean }) {
  return <>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    {decorations && <div className="v15-decor" aria-hidden="true">
      {decor.map(([id, workshopX, workshopY, width, scale, rotation]) => {
        const x = arrange && id === 4 ? 30 : workshopX;
        const y = arrange ? id === 4 ? 108 : id === 3 ? workshopY + 24 : workshopY : workshopY;
        const left = x < 196.5;
        const top = y < 426;
        return <img key={id} src={`/v14/final-art/decor-${id}.webp`} alt="" style={{
          [left ? "left" : "right"]: `calc(${left ? x : 393 - x} * var(--v15-unit))`,
          [top ? "top" : "bottom"]: `calc(${top ? y : 852 - y} * var(--v15-unit))`,
          width: `calc(${width} * var(--v15-unit))`,
          transform: `translate(${left ? -50 : 50}%, ${top ? -50 : 50}%) rotate(${rotation}deg) scale(${scale})`,
        }} />;
      })}
    </div>}
  </>;
}

export default function GiftWorkshop({ gifts, selected, error, onBack, onSelect, onDelete, onPhoto, onLetter, onTrinket, onNext }: {
  gifts: (Gift | null)[]; selected: number | null; error: string;
  onBack: () => void; onSelect: (index: number) => void; onDelete: (index: number) => void;
  onPhoto: () => void; onLetter: () => void; onTrinket: () => void; onNext: () => void;
}) {
  const { lang, w } = useWords();
  const names = lang === "zh" ? labels : { letter:"Letter", photo:"Photo", bear:"Teddy Bear", snow:"Snow Globe", ginger:"Gingerbread" };
  return <section className="gift-workshop">
    <WorkshopBackdrop />
    <div className="v15-scroll">
      <button type="button" className="v15-back" onClick={onBack} aria-label={w("返回工作坊", "Back to workshop")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5L8 12L15 19" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
        {w("返回", "Back")}
      </button>
      <header className="v15-workshop-title">
        <h1>{w("選7個禮物", "Pick 7 gifts")}</h1>
        <p>{w("為倒數的每一天\n準備一份小驚喜", "Prepare a little surprise for\neach day of their countdown")}</p>
      </header>
      <div className="v15-board">
        <div className="v15-slots">
          {[gifts.slice(0,3), gifts.slice(3)].map((row, rowIndex) => (
            <div className="v15-slot-row" key={rowIndex}>
              {row.map((gift, columnIndex) => {
                const i = rowIndex * 3 + columnIndex;
                const label = w(`第 ${i + 1} 份禮物`, `Gift ${i + 1}`);
                return gift
                  ? <DragHandle dropKind="trash" key={i} className="v15-slot" label={`${label} · ${names[gift.type]}`}
                      onActivate={() => onSelect(i)} onDrop={target => { if (target === "trash") onDelete(i); }}>
                      <span className="v15-thumbnail" aria-hidden="true" style={{ transform: thumbnailTransform(gift, i) }}>
                        <GiftArt gift={gift} hideAudio thumbnail />
                      </span>
                    </DragHandle>
                  : <button className="v15-slot" key={i} type="button" aria-label={`${label} · ${w("未選擇", "empty")}`}
                      aria-pressed={selected === i} onClick={() => onSelect(i)}>
                      <img src="/v14/workshop/gift-slot-empty-cropped.png" alt="" />
                    </button>;
              })}
            </div>
          ))}
        </div>
        <div className="v15-tools">
          <div className="v15-trash" data-drop-target="trash"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7" /></svg> {w("拖拽到此刪除", "Drag here to delete")}</div>
          <div className="v15-add">
            <button type="button" onClick={onPhoto}>＋ {w("照片", "Photo")}</button>
            <button type="button" onClick={onLetter}>＋ {w("信件", "Letter")}</button>
            <button type="button" onClick={onTrinket}>＋ {w("小東西", "Trinket")}</button>
          </div>
          {selected !== null && <p role="status">{w("請從下方選擇照片、信件或禮物", "Choose a photo, letter, or gift below")}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="v15-next">
          <StitchedButton disabled={!gifts.every(Boolean)} onClick={onNext}>{w("下一步：調整送禮順序", "Next: Arrange gifts")}</StitchedButton>
        </div>
      </div>
    </div>
  </section>;
}
