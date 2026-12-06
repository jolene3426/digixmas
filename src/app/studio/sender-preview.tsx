"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, type CSSProperties } from "react";
import { useWords } from "./controls";
import { WorkshopBackdrop, giftArtworkHull, thumbnailTransform } from "./gift-workshop";
import { GiftArt, type Gift, type Kind } from "./gifts";
import StitchedButton from "./stitched-button";
import drawers from "./preview-drawers.json";
import "./sender-preview.css";

const art = "/v14/sender-preview";
const ornamentPositions = [[40, 26], [60, 41], [33, 49], [53, 62], [27, 75], [74, 77], [50, 87]];
function visibleBounds(hull: number[][]) {
  const xs = hull.map(([x]) => x);
  const ys = hull.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

const gingerbread = visibleBounds(giftArtworkHull({ type: "ginger", text: "", signature: "" }));
const gingerHeight = (447 / 451) * 1.326;
const gingerWidth = gingerHeight * (gingerbread.right - gingerbread.left) / (gingerbread.bottom - gingerbread.top);
const ornamentFootprint = gingerHeight * gingerWidth;

const letter = visibleBounds(giftArtworkHull({ type: "letter", text: "", signature: "" }));
const letterHeight = Math.sqrt(ornamentFootprint * (letter.bottom - letter.top) / (letter.right - letter.left));
const midpointAdjustment = (letterHeight - gingerHeight) / 2;

function ornamentTransform(gift: Gift, index: number) {
  const hull = giftArtworkHull(gift);
  if (!hull) return undefined;
  const { left, right, top, bottom } = visibleBounds(hull);
  const visibleHeight = bottom - top;
  const currentHeight = Math.sqrt(ornamentFootprint * visibleHeight / (right - left));
  // Share the letter-to-gingerbread height difference between both groups.
  const scale = (currentHeight + (gift.type === "letter" ? -midpointAdjustment : midpointAdjustment)) / visibleHeight;
  const x = -(left + right) * 50;
  const y = -(top + bottom) * 50;
  return `rotate(${index % 2 ? 9 : -9}deg) scale(${scale}) translate(${x}%, ${y}%)`;
}
type View = "calendar" | "tree";

export default function SenderPreview({
  gifts, names, view, onView, recipient, onRecipient, error, pending, retry, onBack, onWrap, onCloseAttempt, onCheckStatus,
}: {
  gifts: (Gift | null)[];
  names: Record<Kind, string>;
  view: View; onView: (view: View) => void;
  recipient: string; onRecipient: (value: string) => void;
  error: string; pending: boolean; retry: boolean;
  onBack: () => void; onWrap: () => void; onCloseAttempt: () => void; onCheckStatus: () => void;
}) {
  const { w } = useWords();
  const [day, setDay] = useState<number | null>(null);
  const drawer = drawers.find(item => item.day === day);
  const gift = drawer && gifts[drawer.day - 19];

  return <section className="gift-workshop s06-preview">
    <WorkshopBackdrop decorations={false} />
    <div className="v15-scroll s06-scroll" onClick={event => {
      if (!(event.target as HTMLElement).closest(".s06-drawer")) setDay(null);
    }}>
      <button type="button" className="v15-back" disabled={pending || retry} onClick={onBack}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5L8 12L15 19" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" /></svg>
        {w("返回", "Back")}
      </button>
      <header>
        <h1>{w("預覽", "Preview")}</h1>
        <p>{view === "calendar" ? w("點點日期，看看裡面的禮物！", "Tap a date to peek inside!")
          : w("25 號時聖誕樹會掛滿禮物！", "This is the tree on Christmas Day!")}</p>
      </header>
      <div className="s06-stage">
        {view === "calendar" ? <div className="s06-house" onKeyDown={event => { if (event.key === "Escape") setDay(null); }}>
          <img src={`${art}/calendar.png`} className="s06-base" alt={w("薑餅屋倒數日曆", "Gingerbread advent calendar")} />
          {drawers.map(item => {
            const position = { left: `${item.x}%`, top: `${item.y}%`, width: `${item.w}%`, height: `${item.h}%` };
            return <div key={item.day}>
              {day === item.day && <img className="s06-open-drawer" src={`${art}/drawer-${item.day}.png`} alt="" style={position} />}
              <button type="button" className="s06-drawer" aria-label={w(`12 月 ${item.day} 日`, `December ${item.day}`)}
                aria-pressed={day === item.day} onClick={() => setDay(day === item.day ? null : item.day)} style={position} />
            </div>;
          })}
          {drawer && gift && <div key={drawer.day} className="s06-reveal" role="status" style={{
            "--drawer-center": `${drawer.x + drawer.w / 2}%`, "--drawer-top": `${drawer.y - 4}%`,
          } as CSSProperties}>
            <div className="s06-patch">
              <svg viewBox="0 0 84 84" aria-hidden="true"><rect x="4" y="4" width="76" height="76" rx="8" fill="none" stroke="#986044" strokeWidth="1.2" strokeDasharray="6 5" strokeLinecap="round" /></svg>
              <span className="sr-only">{names[gift.type]}</span>
              <span className="s06-gift-box" aria-hidden="true"><span className="v15-thumbnail" style={{ transform: thumbnailTransform(gift, drawer.day - 19, true) }}><GiftArt gift={gift} thumbnail hideAudio /></span></span>
            </div>
          </div>}
        </div> : <div className="s06-tree">
          <img src={`${art}/tree.png`} className="s06-base" alt={w("聖誕樹", "Christmas tree")} />
          {ornamentPositions.map(([x, y], index) => {
            const ornament = gifts[index];
            return ornament && <span className="s06-ornament" key={index} role="img" aria-label={names[ornament.type]}
              style={{ left: `${x}%`, top: `${y}%` }}>
              <span className="v15-thumbnail" aria-hidden="true" style={{ transform: ornamentTransform(ornament, index) }}><GiftArt gift={ornament} thumbnail hideAudio /></span>
            </span>;
          })}
        </div>}
      </div>
      <div className="s06-tabs" role="group" aria-label={w("預覽模式", "Preview view")}>
        <button type="button" aria-pressed={view === "calendar"} onClick={() => onView("calendar")}>{w("倒數日曆", "Calendar")}</button>
        <button type="button" aria-pressed={view === "tree"} onClick={() => onView("tree")}>{w("聖誕樹", "Christmas Tree")}</button>
      </div>
      <form className="s06-form" onSubmit={event => {
        event.preventDefault();
        if (!pending && recipient.trim()) onWrap();
      }}>
        <label htmlFor="recipient">{w("要送給誰呢？ *", "Who’s it for? *")}</label>
        <input id="recipient" value={recipient} maxLength={80} required autoComplete="off" disabled={pending || retry}
          onChange={event => onRecipient(event.target.value)} />
        {error && <p role="alert">{error}</p>}
        <StitchedButton standalone type="submit" disabled={pending || !recipient.trim() || gifts.some(item => !item)}>
          {pending ? w("處理中…", "Sending…") : retry ? w("重試這次送出", "Retry this attempt") : w("都做好啦！", "Wrap it up!")}
        </StitchedButton>
        {retry && <div className="s06-retry">
          <button type="button" className="secondary" disabled={pending} onClick={onCloseAttempt}>{w("結束這次送出並返回修改", "Close this attempt and edit")}</button>
          <button type="button" className="secondary" disabled={pending} onClick={onCheckStatus}>{w("返回工作台查看狀態", "Check status in workshop")}</button>
        </div>}
      </form>
    </div>
  </section>;
}
