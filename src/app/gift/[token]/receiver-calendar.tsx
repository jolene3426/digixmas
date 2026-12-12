"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReceiverView } from "@/storage/types";
import { useWords } from "../../studio/controls";
import { FIXED_START, countdownLabel } from "@/lib/countdown";
import { calendarState } from "./calendar-state";
import drawers from "./calendar-drawers.json";
import "../../studio/gift-workshop.css";
import "./receiver-calendar.css";

type Slot = ReceiverView["slots"][number];

export default function ReceiverCalendar({ slots, date, busy, opening, notice, onOpen, onTree }: {
  slots: Slot[]; date: string; busy: boolean; opening: number | null; notice: string;
  onOpen: (slot: Slot, drawer: HTMLButtonElement) => void; onTree: () => void;
}) {
  const { lang, w } = useWords();
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useRef<HTMLImageElement[]>([]);
  const timer = useRef<number>(0);
  const attempt = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [artFailed, setArtFailed] = useState(false);
  const [locked, setLocked] = useState<{ id: number; attempt: number } | null>(null);
  const early = slots[0]?.date < FIXED_START;
  const state = calendarState(date, slots);

  useEffect(() => {
    let active = true;
    // The canvas draws both layers into the 1100 × 1375 artwork coordinate space.
    const sources = ["/v14/receiver-calendar/house-closed.webp", "/v14/receiver-calendar/house-drawers-open.webp"];
    void Promise.all(sources.map(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return image;
    })).then(result => {
      if (active) { images.current = result; setLoaded(true); }
    }).catch(() => { if (active) setArtFailed(true); });
    return () => { active = false; window.clearTimeout(timer.current); };
  }, []);

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    const [closed, open] = images.current;
    if (!ctx || !loaded || !closed || !open) return;
    const opened = new Set(slots.filter(slot => slot.progress.openedAt || slot.id === opening).map(slot => slot.id + 18));
    const draw = (pull = 0) => {
      ctx.clearRect(0, 0, 834, 1189);
      ctx.save();
      ctx.translate(-133, -89);
      ctx.drawImage(closed, 0, 0, 1100, 1375);
      const scale = closed.naturalWidth / 1100;
      for (const [day, x, y, width, height, faceX, faceY, faceW, faceH, dx, dy] of drawers) {
        if (opened.has(day)) ctx.drawImage(open, x * scale, y * scale, width * scale, height * scale, x, y, width, height);
        else if (locked?.id === day - 18 && pull > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(faceX - 4, faceY - 2, faceW + 8, faceH + 9);
          ctx.clip();
          ctx.fillStyle = "#69412a";
          ctx.fillRect(faceX, faceY, faceW, faceH);
          ctx.drawImage(closed, faceX * scale, faceY * scale, faceW * scale, faceH * scale, faceX + dx * pull, faceY + dy * pull, faceW, faceH);
          ctx.restore();
        }
        // Temporary lettering; hand-drawn layers use the same drawer coordinates.
        if (early) {
          const shift = opened.has(day) ? 1 : locked?.id === day - 18 ? pull : 0;
          ctx.save();
          ctx.translate(faceX + dx * shift + faceW / 2, faceY + dy * shift + faceH * .604);
          ctx.fillStyle = "#fff6e6";
          ctx.beginPath();
          ctx.roundRect(-faceW * .445, -faceH * .315, faceW * .89, faceH * .63, 13);
          ctx.fill();
          ctx.fillStyle = "#63391f";
          ctx.font = "bold 48px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(countdownLabel(day - 18), 0, 2, faceW * .83);
          ctx.restore();
        }
      }
      ctx.restore();
    };
    draw();
    if (!locked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    let frame: number;
    function animate(now: number) {
      const progress = Math.min(1, (now - start) / 280);
      draw(.18 * Math.sin(progress * Math.PI * 2) ** 2 * (1 - progress));
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    }
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [early, loaded, locked, opening, slots]);

  function choose(slot: Slot, drawer: HTMLButtonElement) {
    if (busy) return;
    window.clearTimeout(timer.current);
    if (!slot.content && !slot.progress.openedAt) {
      setLocked({ id: slot.id, attempt: ++attempt.current });
      timer.current = window.setTimeout(() => setLocked(null), 2500);
    } else {
      setLocked(null);
      onOpen(slot, drawer);
    }
  }

  const day = Number(date.slice(-2));
  const subtitle = locked ? w("還沒到這一天，請再等等", "Not quite yet") : {
    all: state.afterChristmas ? w("所有禮物都拆開囉", "You've unwrapped all your gifts") : w("所有禮物都拆開囉！", "You've unwrapped all your gifts!"),
    remaining: w("打開剩下的禮物吧", "Open your remaining gifts"),
    opened: w("今天的箱子已經打開囉！", "You've opened today's box!"),
    tap: w("打開屬於今天的箱子！", "Tap to open today's box!"),
  }[state.subtitle];
  const supporting = {
    blank: "",
    "catch-up": w("快來補開之前的禮物！", "Open previous gifts to catch up!"),
    christmas: early ? "D-Day" : w("聖誕快樂！", "Merry Christmas!"),
    countdown: early ? w(`還有 ${state.daysRemaining} 天倒數結束`, `${state.daysRemaining} ${state.daysRemaining === 1 ? "day" : "days"} to go`) : w(`距離聖誕節還有 ${state.daysRemaining} 天`, `${state.daysRemaining} ${state.daysRemaining === 1 ? "day" : "days"} until Christmas Day`),
  }[state.supporting];

  return <main className="gift-workshop r05-calendar" lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <div className="v15-scroll r05-content">
      <header>
        <h1>{early ? (state.afterChristmas ? w("倒數完成！", "Countdown complete!") : countdownLabel(7 - state.daysRemaining)) : state.afterChristmas ? w("聖誕快樂！", "Merry Christmas!") : w(`今天是12月${day}日`, `Today is Dec. ${day}`)}</h1>
        <p role="status" className="r05-subtitle" data-locked={!!locked}><span key={subtitle}>{subtitle}</span></p>
        <p className="r05-notice" role="status">{artFailed ? w("無法載入薑餅屋，仍可選擇日期。", "House artwork could not load. Dates are still available.") : notice}</p>
      </header>
      <div className="r05-stage">
        <div className="r05-house">
          <canvas width={834} height={1189} ref={canvas} role="img" aria-label={w("薑餅屋倒數日曆", "Gingerbread advent calendar")} />
          {drawers.map(([day, , , , , x, y, width, height, dx, dy]) => {
            const slot = slots.find(item => item.id === day - 18);
            if (!slot) return null;
            const opened = !!slot.progress.openedAt || opening === slot.id;
            const label = opened ? w("已開啟", "opened") : slot.content ? w("可開啟", "available") : w("未解鎖", "locked");
            return <button key={day} type="button" disabled={busy} onClick={event => choose(slot, event.currentTarget)}
              aria-label={early ? `${countdownLabel(slot.id)} · ${label}` : w(`12月${day}日 ${label}`, `December ${day}, ${label}`)}
              style={{left: `${(x + width / 2 + (opened ? dx : 0) - 133) / 834 * 100}%`, top: `${(y + height / 2 + (opened ? dy : 0) - 89) / 1189 * 100}%`,
                width: `${width / 834 * 100}%`, height: `${height / 1189 * 100}%`}}>
              {artFailed && (early ? countdownLabel(slot.id) : day)}
            </button>;
          })}
        </div>
      </div>
      <p className="r05-support">{supporting}</p>
      <div className="r05-actions">
        <button type="button" className="r05-tree" disabled={busy} onClick={onTree}>{w("查看聖誕樹", "View Christmas tree")}</button>
        <a href="/studio"><span aria-hidden="true">‹</span>{w("回到我的工作坊", "Back to my workshop")}</a>
      </div>
    </div>
  </main>;
}
