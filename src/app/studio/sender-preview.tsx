"use client";

/* eslint-disable @next/next/no-img-element */
import Image from "next/image";
import { useState, type CSSProperties } from "react";
import { useWords } from "./controls";
import { WorkshopBackdrop, giftArtworkHull, thumbnailTransform } from "./gift-workshop";
import { GiftArt, type Gift, type Kind } from "./gifts";
import StitchedButton from "./stitched-button";
import drawers from "./preview-drawers.json";
import countdownDrawers from "../gift/[token]/calendar-drawers.json";

import "./sender-preview.css";

// Clip just the selected drawer from the same open artwork as the receiver.
function drawerClip(day: number) {
  const [, x, y, width, height] = countdownDrawers[day - 19];
  return `inset(${100 * y / 1375}% ${100 * (1100 - x - width) / 1100}% ${100 * (1375 - y - height) / 1375}% ${100 * x / 1100}%)`;
}

const art = "/v14/sender-preview";
const ornamentPositions = [[40, 26], [60, 41], [33, 49], [53, 62], [27, 75], [74, 77], [50, 87]];
function visibleBounds(hull: number[][]) {
  const xs = hull.map(([x]) => x);
  const ys = hull.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function ornamentTransform(gift: Gift, index: number) {
  const hull = giftArtworkHull(gift);
  if (!hull) return undefined;
  const { left, right, top, bottom } = visibleBounds(hull);
  // The preview renders the WebP, whose nonzero alpha rows are 236–1194
  // of 1500. The legacy PNG hull still supplies the existing anchor.
  const visibleHeight = gift.type === "bear" ? 959 / 1500 : bottom - top;
  // Match Receiver PR5's unrotated artwork height relative to the tree width.
  const visibleHeightInTreeWidths = .17 * 419 / 328;
  const scale = visibleHeightInTreeWidths / (0.121 * 1089 / 850) / visibleHeight;
  const x = -(left + right) * 50;
  const y = -(top + bottom) * 50;
  return `rotate(${index % 2 ? 9 : -9}deg) scale(${scale}) translate(${x}%, ${y}%)`;
}
type View = "calendar" | "tree";

type PreviewProps = {
  startEarly?: boolean;
  gifts: (Gift | null)[];
  names: Record<Kind, string>;
  view: View; onView: (view: View) => void;
  recipient: string; onBack: () => void;
} & ({
  readOnly: true; loading?: boolean; onShare: () => void; onOpen: (index: number) => void;
} | {
  readOnly?: false; onRecipient: (value: string) => void;
  error: string; pending: boolean; retry: boolean;
  onWrap: () => void; onCloseAttempt: () => void; onCheckStatus: () => void;
});

export default function SenderPreview(props: PreviewProps) {
  const { gifts, names, view, onView, recipient, onBack, startEarly } = props;
  const loading = props.readOnly && props.loading;
  const pending = !props.readOnly && props.pending;
  const retry = !props.readOnly && props.retry;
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
        <p>{view === "calendar" ? (startEarly
          ? w("點點抽屜，看看裡面的禮物！", "Tap a drawer to peek inside!")
          : w("點點日期，看看裡面的禮物！", "Tap a date to peek inside!"))
          : <>
            <span className="s06-tree-subtitle-line">{w("你做的禮物會變成掛飾讓收件者掛到樹上", "Your gifts become tree ornaments")}</span>
            <span className="s06-tree-subtitle-line">{w("這是7天後掛滿的樣子～", "Here's their Christmas tree on day 7")}</span>
          </>}</p>
      </header>
      <div className="s06-stage" aria-busy={loading}>
        {loading && <span className="s06-loading" role="status"><span className="sr-only">{w("載入中…", "Loading…")}</span></span>}
        <div className="s06-house" data-countdown={!!startEarly} hidden={view !== "calendar" || loading} onKeyDown={event => { if (event.key === "Escape") setDay(null); }}>
          {startEarly ? <>
            <img src="/v14/receiver-calendar/house-countdown-closed.webp" className="s06-base" alt={w("薑餅屋倒數日曆", "Gingerbread advent calendar")} />
            {day !== null && <img src="/v14/receiver-calendar/house-countdown-open.webp" className="s06-base" alt="" style={{ clipPath: drawerClip(day) }} />}
          </> : <Image src="/v14/final-art/house-closed.webp" className="s06-base" alt={w("薑餅屋倒數日曆", "Gingerbread advent calendar")}
            width={1800} height={2250} sizes="88vw" preload />}
          {drawers.map(item => {
            const position = { left: `${item.x}%`, top: `${item.y}%`, width: `${item.w}%`, height: `${item.h}%` };
            // Hit the closed drawer face, not the overlapping open-art patch.
            const [, , , , , x, y, width, height] = countdownDrawers[item.day - 19];
            const target = { left: `${(x + width / 2 - 133) / 834 * 100}%`, top: `${(y + height / 2 - 89) / 1189 * 100}%`,
              width: `${width / 834 * 100}%`, height: `${height / 1189 * 100}%` };
            return <div key={item.day}>
              {!startEarly && day === item.day && <img className="s06-open-drawer" src={`/v14/final-art/drawer-${item.day}.webp`} alt="" style={position} />}
              <button type="button" disabled={loading} className="s06-drawer" aria-label={startEarly ? `Day ${item.day - 18}` : w(`12 月 ${item.day} 日`, `December ${item.day}`)}
                aria-pressed={day === item.day} onClick={() => props.readOnly ? props.onOpen(item.day - 19) : setDay(day === item.day ? null : item.day)} style={target} />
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
        </div>
        <div className="s06-tree" hidden={view !== "tree"}>
          <Image src={`${art}/tree.png`} className="s06-base" alt={w("聖誕樹", "Christmas tree")}
            width={850} height={1089} sizes="66vw" loading="eager" fetchPriority={view === "tree" ? "high" : "low"} />
          {ornamentPositions.map(([x, y], index) => {
            const ornament = gifts[index];
            return ornament && <span className="s06-ornament" key={index} role="img" aria-label={names[ornament.type]}
              style={{ left: `${x}%`, top: `${y}%` }}>
              <span className="v15-thumbnail" aria-hidden="true" style={{ transform: ornamentTransform(ornament, index) }}><GiftArt gift={ornament} thumbnail hideAudio /></span>
            </span>;
          })}
        </div>
      </div>
      <div inert={loading} className="s06-tabs" role="group" aria-label={w("預覽模式", "Preview view")}>
        <button type="button" aria-pressed={view === "calendar"} onClick={() => onView("calendar")}>{w("倒數日曆", "Calendar")}</button>
        <button type="button" aria-pressed={view === "tree"} onClick={() => onView("tree")}>{w("聖誕樹", "Christmas Tree")}</button>
      </div>
      {props.readOnly ? <div className="s06-form" inert={loading}>
        {!loading && <dl className="s06-recipient">
          <dt>{w("收件人", "Recipient")}</dt>
          <dd>{recipient}</dd>
        </dl>}
        <StitchedButton standalone type="button" onClick={props.onShare}>{w("分享連結", "Share link")}</StitchedButton>
      </div> : <form className="s06-form" onSubmit={event => {
        event.preventDefault();
        if (!pending && recipient.trim()) props.onWrap();
      }}>
        <label htmlFor="recipient">{w("你要送給誰？（name） *", "Who’s it for? (name) *")}</label>
        <input id="recipient" value={recipient} maxLength={80} required autoComplete="off" disabled={pending || retry}
          onChange={event => props.onRecipient(event.target.value)} />
        {props.error && <p role="alert">{props.error}</p>}
        <StitchedButton standalone type="submit" disabled={pending || !recipient.trim() || gifts.some(item => !item)}>
          {pending ? w("處理中…", "Sending…") : retry ? w("重試這次送出", "Retry this attempt") : w("都做好啦！", "Wrap it up!")}
        </StitchedButton>
        {retry && <div className="s06-retry">
          <button type="button" className="secondary" disabled={pending} onClick={props.onCloseAttempt}>{w("結束這次送出並返回修改", "Close this attempt and edit")}</button>
          <button type="button" className="secondary" disabled={pending} onClick={props.onCheckStatus}>{w("返回工作坊查看狀態", "Check status in workshop")}</button>
        </div>}
      </form>}
    </div>
  </section>;
}
