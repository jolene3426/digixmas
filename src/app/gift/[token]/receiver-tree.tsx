"use client";
import { useRef, type PointerEvent } from "react";
import type { ReceiverView } from "@/storage/types";
import { useWords } from "../../studio/controls";
import { showTomorrowReminder } from './calendar-state';

export default function ReceiverTree({ calendar, selected, onHang, onBack, onShare, busy, today }: { calendar: ReceiverView; selected: number | null; onHang: () => void; onBack: () => void; onShare: () => void; busy: boolean; today: string }) {
  const { w } = useWords();
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const target = useRef<HTMLButtonElement>(null);
  const slots = [...calendar.slots].sort((a, b) => a.date.localeCompare(b.date));
  const selectedSlot = slots.find(slot => slot.id === selected);
  function start(event: PointerEvent<HTMLButtonElement>) {
    pointer.current = { x: event.clientX, y: event.clientY };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!pointer.current) return;
    const dx = event.clientX - pointer.current.x, dy = event.clientY - pointer.current.y;
    if (Math.hypot(dx, dy) > 10) dragged.current = true;
    if (dragged.current) event.currentTarget.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  function end(event: PointerEvent<HTMLButtonElement>) {
    if (!pointer.current) return;
    pointer.current = null;
    event.currentTarget.style.transform = "";
    const rect = target.current?.getBoundingClientRect();
    if (dragged.current && rect && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) onHang();
  }
  return <section className="recipient-tree-screen"><h2>{selected === null ? w("聖誕樹", "Christmas tree") : w("把禮物掛到樹上", "Hang your gift on the tree")}</h2>{selected !== null && <p>{w("拖曳禮物到發亮的日期，也可以直接點選該位置。", "Drag the gift to the highlighted date, or select that spot.")}</p>}<div className="recipient-tree" aria-label={w("聖誕樹", "Christmas tree")}>{slots.map((slot, index) => <button ref={slot.id === selected ? target : undefined} key={slot.id} className={`recipient-spot spot-${index}${slot.id === selected && !slot.progress.hangingAt ? " target" : ""}`} disabled={busy || slot.id !== selected || !!slot.progress.hangingAt} onClick={onHang} aria-label={`${slot.date} ${slot.progress.hangingAt ? w("已掛上", "On the tree") : w("掛上禮物", "Hang gift")}`}>{slot.progress.hangingAt ? "✦" : slot.date.slice(-2)}</button>)}</div>{selectedSlot && !selectedSlot.progress.hangingAt && <button className="recipient-pending" disabled={busy} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={event => { pointer.current = null; event.currentTarget.style.transform = ""; }} onClick={() => { if (!dragged.current) onHang(); dragged.current = false; }} aria-label={w("將禮物掛到對應日期", "Hang the gift on its date")}>✦</button>}{selectedSlot?.progress.hangingAt && <p role="status">{showTomorrowReminder(today) ? w("記得明天也要回來哦！", "Remember to come back tomorrow!") : w("這份禮物已掛上聖誕樹。", "This gift is on the tree.")}</p>}<button className="secondary" onClick={onShare}>{w("分享", "Share")}</button><button className="secondary" onClick={onBack}>{w("返回日曆", "Back to calendar")}</button></section>;
}
