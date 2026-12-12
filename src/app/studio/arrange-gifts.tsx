"use client";

import CountdownOptions from "./countdown-options";
import { countdownLabel } from "@/lib/countdown";
import { useState } from "react";
import { useWords } from "./controls";
import { DragHandle } from "./drag-handle";
import { thumbnailTransform, WorkshopBackdrop } from "./gift-workshop";
import { GiftArt, type Gift, type Kind } from "./gifts";
import StitchedButton from "./stitched-button";
import "./arrange-gifts.css";

export default function ArrangeGifts({ startEarly, onStartEarly, gifts, names, onBack, onNext, onSwap, onMove, onShuffle }: {
  startEarly: boolean | null; onStartEarly: (value: boolean) => void;
  gifts: (Gift | null)[];
  names: Record<Kind, string>;
  onBack: () => void;
  onNext: () => void;
  onSwap: (from: number, to: number) => void;
  onMove: (index: number, delta: number) => void;
  onShuffle: () => void;
}) {
  const { w } = useWords();
  const [choosing, setChoosing] = useState(startEarly !== null);
  const [selected, setSelected] = useState<number | null>(null);

  return <section className="gift-workshop s05-arrange">
    <WorkshopBackdrop arrange />
    <div className="v15-scroll s05-scroll">
      <button type="button" className="v15-back" onClick={onBack} aria-label={w("返回選擇禮物", "Back to gift selection")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5L8 12L15 19" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {w("返回", "Back")}
      </button>
      <header className="v15-workshop-title">
        <h1>{w("調整送禮順序", "Arrange Gifts")}</h1>
        <p>{w("決定對方每天會\n拆開哪一份禮物", "Decide which surprise\nthey'll unwrap each day")}</p>
      </header>
      <div className="s05-board">
        <h2>{startEarly ? w("七天倒數", "Countdown") : "DECEMBER"}</h2>
        <p className="s05-hint">{w("拖曳以調整順序", "Drag to reorder")}</p>
        <p id="s05-keyboard-hint" className="sr-only">
          {w("聚焦禮物後，按左鍵或右鍵調整順序。", "Focus a gift and press Left or Right Arrow to reorder it.")}
        </p>
        <div className="s05-dates">
          {[0, 3].map(start => <div className="s05-row" key={start}>
            {gifts.slice(start, start === 0 ? 3 : 7).map((gift, offset) => {
              const index = start + offset;
              const date = 19 + index;
              const day = startEarly ? countdownLabel(index + 1) : w(`12月 ${date} 日`, `December ${date}`);
              return <div key={date} className={`s05-cell ${date === 25 ? "s05-christmas" : ""}`}
                data-drop-target={gift ? `order-${index}` : undefined}>
                {gift && <DragHandle dropKind="order" className="s05-gift" label={`${day} · ${names[gift.type]}`}
                  pressed={selected === index} onActivate={() => setSelected(index)}
                  describedBy="s05-keyboard-hint"
                  onKeyDown={event => {
                    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
                    const target = index + delta;
                    if (!delta || !gifts[target]) return;
                    event.preventDefault();
                    onMove(index, delta);
                    setSelected(target);
                    const card = event.currentTarget.closest(".s05-dates")
                      ?.querySelector<HTMLButtonElement>(`[data-drop-target="order-${target}"] button`);
                    card?.focus();
                  }}
                  onDrop={target => { if (target.startsWith("order-")) {
                    const destination = Number(target.slice(6));
                    onSwap(index, destination);
                    setSelected(destination);
                  } }}>
                  <span className="s05-date" aria-hidden="true">{startEarly ? countdownLabel(index + 1) : date}</span>
                  <span className="s05-art" aria-hidden="true">
                    <span className="v15-thumbnail" style={{ transform: thumbnailTransform(gift, index, true) }}>
                      <GiftArt gift={gift} hideAudio thumbnail />
                    </span>
                  </span>
                </DragHandle>}
                {!startEarly && date === 25 && <span className="s05-holiday">{w("聖誕節！", "Christmas Day!")}</span>}
              </div>;
            })}
          </div>)}
        </div>
        <button type="button" className="s05-shuffle" onClick={() => { onShuffle(); setSelected(null); }}>
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 14H10C25 14 23 34 38 34H43M38 29L43 34L38 39M5 34H10C25 34 23 14 38 14H43M38 9L43 14L38 19" /></svg>
          {w("試試看隨機排列", "Can't decide? Try shuffle")}
        </button>
        {choosing && <CountdownOptions value={startEarly} onChange={onStartEarly} />}
        <div className="s05-next">{choosing
          ? <StitchedButton disabled={startEarly === null} onClick={onNext}>{w("下一步：預覽", "Next: Preview")}</StitchedButton>
          : <StitchedButton onClick={() => {
            setChoosing(true);
            requestAnimationFrame(() => document.querySelector(".s05-next")?.scrollIntoView({ block: "end" }));
          }}>{w("排列完成", "Done arranging")}</StitchedButton>}</div>
      </div>
    </div>
  </section>;
}
